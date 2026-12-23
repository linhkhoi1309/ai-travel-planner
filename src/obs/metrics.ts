// Metrics and the SLO, computed from the `spans` and `logs` tables on each
// request: SQL selects the rows of the window, never a second counter.
//
// A plan is a run whose build phase ended in the window, or a run that failed
// (a phase ended with a model error). Its time is the sum of its phase spans,
// which is the agent's own budget: the user's time between the two
// confirmations is not counted. A plan is good when it was built and took at
// most 60 s; a failure is a miss.
import type { Db } from '../db.js';

export const SLO = { target: 0.9, thresholdSeconds: 60, windowMinutes: 60, minPlans: 3 } as const;
export const MODEL_ERRORS = { count: 2, windowMinutes: 10 } as const;

export interface PlanOutcome {
  runId: string;
  endedAt: string;
  ms: number;
  built: boolean;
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

/** Plans whose last phase ended in [from, to). */
export function planOutcomes(db: Db, from: Date, to: Date): PlanOutcome[] {
  const rows = db
    .prepare(
      `SELECT run_id, name, ended_at, ms, ok, attrs FROM spans
       WHERE kind = 'run' AND run_id IN (
         SELECT run_id FROM spans WHERE kind = 'run' AND ended_at >= ? AND ended_at < ?
           AND (name = 'build' OR ok = 0))
       ORDER BY ended_at`,
    )
    .all(from.toISOString(), to.toISOString()) as unknown as PhaseRow[];
  const byRun = new Map<string, PhaseRow[]>();
  for (const r of rows) byRun.set(r.run_id, [...(byRun.get(r.run_id) ?? []), r]);
  const out: PlanOutcome[] = [];
  for (const [runId, phases] of byRun) {
    const last = phases[phases.length - 1]!;
    if (last.ended_at < from.toISOString() || last.ended_at >= to.toISOString()) continue;
    const ms = phases.reduce((sum, p) => sum + p.ms, 0);
    const failed = phases.some((p) => p.ok === 0);
    const built = phases.some(
      (p) => p.name === 'build' && (JSON.parse(p.attrs) as { built?: boolean }).built === true,
    );
    out.push({
      runId,
      endedAt: last.ended_at,
      ms,
      built,
      failed,
      good: built && !failed && ms <= SLO.thresholdSeconds * 1000,
    });
  }
  return out;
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
  // The agent's model calls are spans; a companion score is no run, so its call is a log line.
  const spendMonthUsd =
    count(
      `SELECT SUM(json_extract(attrs, '$.costUsd')) AS n FROM spans
       WHERE kind = 'model' AND ended_at >= ? AND ended_at < ?`,
      monthStart,
      to.toISOString(),
    ) +
    count(
      `SELECT SUM(json_extract(fields, '$.costUsd')) AS n FROM logs
       WHERE event = 'companion.model_call' AND time >= ? AND time <= ?`,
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
    spendCapUsd,
    slo: sloStatus(db, now),
    hourly,
  };
}
