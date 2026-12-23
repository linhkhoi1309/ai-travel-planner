// Metrics and the SLO, computed from the `spans` and `logs` tables on each
// request: SQL selects the rows of the window, never a second counter.
//
// A plan is one attempt to get a schedule (review on #64, points 6-9):
// - each build: its time is the draft's propose plus that build, so a rebuild
//   is a new plan and does not add up the earlier builds;
// - a phase that failed (a model error) is a miss, and a retry after it is
//   judged on its own;
// - a propose that stopped with no proposal (a limit) is a miss: no build
//   can follow it.
// Times are the agent's own budget: the user's time between the two
// confirmations is not counted. A plan is good when the schedule was built,
// passed the validator (accepted) and took at most 60 s.
import type { Db } from '../db.js';

export const SLO = { target: 0.9, thresholdSeconds: 60, windowMinutes: 60, minPlans: 3 } as const;
export const MODEL_ERRORS = { count: 2, windowMinutes: 10 } as const;

export interface PlanOutcome {
  runId: string;
  endedAt: string;
  ms: number;
  built: boolean;
  /** The schedule passed the validator (not the best draft after a limit). */
  accepted: boolean;
  failed: boolean;
  good: boolean;
}

interface PhaseRow {
  run_id: string;
  name: string;
  ended_at: string;
  ms: number;
  ok: number;
  attrs: string;
}

/** Plans (attempts) that ended in [from, to), oldest first. */
export function planOutcomes(db: Db, from: Date, to: Date): PlanOutcome[] {
  const rows = db
    .prepare(
      `SELECT run_id, name, ended_at, ms, ok, attrs FROM spans
       WHERE kind = 'run' AND ended_at >= ? AND ended_at < ?
         AND (name = 'build' OR ok = 0
              OR (name = 'propose' AND json_extract(attrs, '$.result') = 0))
       ORDER BY ended_at, id`,
    )
    .all(from.toISOString(), to.toISOString()) as unknown as PhaseRow[];
  const proposeMs = db.prepare(
    `SELECT ms FROM spans WHERE kind = 'run' AND name = 'propose' AND ok = 1
       AND run_id = ? AND ended_at <= ? ORDER BY ended_at DESC LIMIT 1`,
  );
  return rows.map((r) => {
    const attrs = JSON.parse(r.attrs) as { built?: boolean; accepted?: boolean };
    const failed = r.ok === 0;
    const isBuild = r.name === 'build';
    const before = isBuild
      ? ((proposeMs.get(r.run_id, r.ended_at) as { ms: number } | undefined)?.ms ?? 0)
      : 0;
    const ms = before + r.ms;
    const built = isBuild && !failed && attrs.built === true;
    const accepted = built && attrs.accepted === true;
    return {
      runId: r.run_id,
      endedAt: r.ended_at,
      ms,
      built,
      accepted,
      failed,
      good: accepted && ms <= SLO.thresholdSeconds * 1000,
    };
  });
}

export function modelErrors(db: Db, from: Date, to: Date): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS n FROM spans WHERE kind = 'run' AND ok = 0
       AND json_extract(attrs, '$.error') = 'model' AND ended_at >= ? AND ended_at < ?`,
    )
    .get(from.toISOString(), to.toISOString()) as { n: number };
  return row.n;
}

export interface SloStatus {
  target: number;
  thresholdSeconds: number;
  windowMinutes: number;
  plans: number;
  good: number;
  /** good / plans; null with no plan in the window. */
  ratio: number | null;
  /** Failing only with enough plans to judge (SLO.minPlans). */
  failing: boolean;
}

export function sloStatus(db: Db, now: Date): SloStatus {
  const plans = planOutcomes(db, new Date(now.getTime() - SLO.windowMinutes * 60_000), now);
  const good = plans.filter((p) => p.good).length;
  const ratio = plans.length === 0 ? null : good / plans.length;
  return {
    target: SLO.target,
    thresholdSeconds: SLO.thresholdSeconds,
    windowMinutes: SLO.windowMinutes,
    plans: plans.length,
    good,
    ratio,
    failing: plans.length >= SLO.minPlans && ratio !== null && ratio < SLO.target,
  };
}

function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[i]!;
}

export const WINDOWS = { '24h': 24, '7d': 24 * 7 } as const;
export type Window = keyof typeof WINDOWS;

export function metrics(db: Db, now: Date, window: Window, spendCapUsd: number | null) {
  const to = now;
  const from = new Date(now.getTime() - WINDOWS[window] * 3_600_000);
  const range = [from.toISOString(), to.toISOString()];
  const plans = planOutcomes(db, from, to);
  const seconds = plans
    .filter((p) => p.built)
    .map((p) => p.ms / 1000)
    .sort((a, b) => a - b);

  const count = (sql: string, ...args: (string | number)[]) =>
    (db.prepare(sql).get(...args) as { n: number | null }).n ?? 0;
  const toolCalls = count(
    `SELECT COUNT(*) AS n FROM spans WHERE kind = 'tool' AND ended_at >= ? AND ended_at < ?`,
    ...range,
  );
  const toolOk = count(
    `SELECT COUNT(*) AS n FROM spans WHERE kind = 'tool' AND ok = 1 AND ended_at >= ? AND ended_at < ?`,
    ...range,
  );
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const spendMonthUsd = count(
    `SELECT SUM(json_extract(attrs, '$.costUsd')) AS n FROM spans
     WHERE kind = 'model' AND ended_at >= ? AND ended_at < ?`,
    monthStart,
    to.toISOString(),
  );

  // Plans and model errors per hour, oldest first, for the charts.
  const hours = WINDOWS[window];
  const hourly = Array.from({ length: hours }, (_, i) => {
    const start = new Date(from.getTime() + i * 3_600_000);
    const end = new Date(start.getTime() + 3_600_000);
    const inHour = plans.filter(
      (p) => p.endedAt >= start.toISOString() && p.endedAt < end.toISOString(),
    );
    return {
      hour: start.toISOString(),
      plans: inHour.length,
      good: inHour.filter((p) => p.good).length,
      p90Seconds: percentile(
        inHour
          .filter((p) => p.built)
          .map((p) => p.ms / 1000)
          .sort((a, b) => a - b),
        0.9,
      ),
    };
  });

  return {
    window,
    from: from.toISOString(),
    to: to.toISOString(),
    plans: plans.length,
    plansGood: plans.filter((p) => p.good).length,
    /** Built but still breaking a rule (the best draft after a limit). */
    plansRejected: plans.filter((p) => p.built && !p.accepted).length,
    plansPerHour: plans.length / hours,
    planSeconds: { p50: percentile(seconds, 0.5), p90: percentile(seconds, 0.9) },
    toolCalls,
    toolStructureOkShare: toolCalls === 0 ? null : toolOk / toolCalls,
    repairs: count(
      `SELECT COUNT(*) AS n FROM spans WHERE kind = 'repair' AND ended_at >= ? AND ended_at < ?`,
      ...range,
    ),
    limitStops: count(
      `SELECT COUNT(*) AS n FROM spans WHERE kind = 'run'
       AND json_extract(attrs, '$.limitReached') IS NOT NULL AND ended_at >= ? AND ended_at < ?`,
      ...range,
    ),
    modelErrors: modelErrors(db, from, to),
    violationsBlocked: count(
      `SELECT COUNT(*) AS n FROM spans WHERE kind = 'validator' AND ok = 0
       AND ended_at >= ? AND ended_at < ?`,
      ...range,
    ),
    spendMonthUsd,
    /** Only the planning agent's model calls; companion scoring is not traced. */
    spendScope: 'planning' as const,
    spendCapUsd,
    slo: sloStatus(db, now),
    hourly,
  };
}
