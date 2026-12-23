// The alert (PA#5 criterion 3): checked every minute in the server. It fires
// when the SLO fails (under 90% of at least 3 plans in the last hour built
// within 60 s) or when 2+ model errors happen in 10 minutes, and resolves when
// that stops. Each change writes one `alerts` row and one notification
// (Discord); a rule that stays firing notifies once. A firing message that
// could not be sent is sent again on the next check. With no channel
// (notify: null) nothing is sent and nothing is counted as notified.
import type { Db } from '../db.js';
import type { Logger } from './log.js';
import { MODEL_ERRORS, SLO, modelErrors, sloStatus } from './metrics.js';

export type AlertRule = 'slo' | 'model_errors';

export interface AlertChange {
  rule: AlertRule;
  status: 'firing' | 'resolved';
  at: string;
  detail: string;
}

export type Notify = (text: string) => Promise<void>;

export interface AlerterOptions {
  db: Db;
  now: () => Date;
  /** null: no channel is set up; the history still records each change. */
  notify: Notify | null;
  log?: Logger | undefined;
}

interface OpenAlert {
  id: number;
  rule: AlertRule;
  fired_at: string;
  detail: string;
  notified: number;
}

export function createAlerter({ db, now, notify, log }: AlerterOptions) {
  const evaluate = (at: Date): Record<AlertRule, { failing: boolean; detail: string }> => {
    const slo = sloStatus(db, at);
    const errors = modelErrors(
      db,
      new Date(at.getTime() - MODEL_ERRORS.windowMinutes * 60_000),
      at,
    );
    return {
      slo: {
        failing: slo.failing,
        detail:
          slo.ratio === null
            ? 'no plans in the last hour'
            : `${slo.good}/${slo.plans} valid plans built within ${SLO.thresholdSeconds} s in the last ${SLO.windowMinutes} min (${Math.round(slo.ratio * 100)}%, target ${SLO.target * 100}%)`,
      },
      model_errors: {
        failing: errors >= MODEL_ERRORS.count,
        detail: `${errors} model errors in the last ${MODEL_ERRORS.windowMinutes} min (alert at ${MODEL_ERRORS.count})`,
      },
    };
  };

  const send = async (id: number, change: AlertChange) => {
    if (!notify) return;
    const title = change.rule === 'slo' ? 'SLO: valid plans within 60 s' : 'Model errors';
    const text = `[atp-web] ${change.status === 'firing' ? 'FIRING' : 'RESOLVED'}: ${title}, ${change.detail} (${change.at})`;
    try {
      await notify(text);
      db.prepare('UPDATE alerts SET notified = notified + 1 WHERE id = ?').run(id);
      log?.info('alert.notified', { rule: change.rule, status: change.status, alertId: id });
    } catch (err) {
      log?.error('alert.notify_failed', { rule: change.rule, alertId: id, error: err });
    }
  };

  return {
    /** One check: returns what changed (and has written and notified it). */
    async check(): Promise<AlertChange[]> {
      const at = now();
      const state = evaluate(at);
      const open = db
        .prepare(
          'SELECT id, rule, fired_at, detail, notified FROM alerts WHERE resolved_at IS NULL',
        )
        .all() as unknown as OpenAlert[];
      const changes: AlertChange[] = [];
      for (const rule of ['slo', 'model_errors'] as const) {
        const current = open.find((a) => a.rule === rule);
        const { failing, detail } = state[rule];
        if (failing && !current) {
          const change: AlertChange = { rule, status: 'firing', at: at.toISOString(), detail };
          const { lastInsertRowid } = db
            .prepare('INSERT INTO alerts (rule, fired_at, detail) VALUES (?, ?, ?)')
            .run(rule, change.at, detail);
          log?.warn('alert.fired', { rule, detail, alertId: Number(lastInsertRowid) });
          await send(Number(lastInsertRowid), change);
          changes.push(change);
        } else if (!failing && current) {
          const change: AlertChange = { rule, status: 'resolved', at: at.toISOString(), detail };
          db.prepare('UPDATE alerts SET resolved_at = ? WHERE id = ?').run(change.at, current.id);
          log?.info('alert.resolved', { rule, detail, alertId: current.id });
          await send(current.id, change);
          changes.push(change);
        } else if (failing && current && current.notified === 0) {
          // The firing message did not go out last time: try it again.
          await send(current.id, {
            rule,
            status: 'firing',
            at: current.fired_at,
            detail: current.detail,
          });
        }
      }
      return changes;
    },
  };
}

export type Alerter = ReturnType<typeof createAlerter>;

/** Runs `alerter.check` every `everyMs`; returns a function that stops it. */
export function startAlerts(alerter: Alerter, everyMs: number, log?: Logger): () => void {
  const id = setInterval(() => {
    alerter.check().catch((err: unknown) => log?.error('alert.check_failed', { error: err }));
  }, everyMs);
  id.unref();
  return () => clearInterval(id);
}

/** Posts to a Discord webhook; rejects on a network error or an error status. */
export function discordNotifier(url: string, fetchFn: typeof fetch = fetch): Notify {
  return async (text) => {
    const res = await fetchFn(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: text }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Discord answered ${res.status}`);
  };
}

export function alertHistory(db: Db, limit = 100) {
  return db
    .prepare(
      `SELECT id, rule, fired_at AS firedAt, resolved_at AS resolvedAt, detail, notified
       FROM alerts ORDER BY id DESC LIMIT ?`,
    )
    .all(limit);
}
