// The operations pages' API (PA#5 criterion 3), for the admin and observer
// roles only, all read-only:
//   GET /v1/ops/runs?q=&from=&to=   agent runs, newest first; q is a run id or a request id
//   GET /v1/ops/runs/:runId         the run's spans (the waterfall) and log lines
//   GET /v1/ops/logs?q=&event=      log lines, newest first
//   GET /v1/ops/metrics?window=     24h | 7d
//   GET /v1/ops/alerts              the SLO now and the alert history
//   GET /v1/ops/plan-sessions       each plan from opened to saved, per mode (criterion 4)
import { Router } from 'express';
import { requireRole } from '../auth/middleware.js';
import type { Sessions } from '../auth/sessions.js';
import type { Db } from '../db.js';
import { alertHistory } from '../obs/alerts.js';
import { metrics, sloStatus, WINDOWS, type Window } from '../obs/metrics.js';
import { spansOf } from '../obs/trace.js';
import { sendProblem } from '../problem.js';

export interface OpsDeps {
  db: Db;
  sessions: Sessions;
  now: () => Date;
  /** MODEL_SPEND_CAP_USD, shown against this month's spend. */
  spendCapUsd: number | null;
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const isoOr = (v: unknown, fallback: Date): string => {
  const t = Date.parse(str(v));
  return Number.isNaN(t) ? fallback.toISOString() : new Date(t).toISOString();
};

interface LogRow {
  id: number;
  time: string;
  level: string;
  event: string;
  request_id: string | null;
  run_id: string | null;
  user_id: number | null;
  fields: string;
}

const logView = (r: LogRow) => ({
  id: r.id,
  time: r.time,
  level: r.level,
  event: r.event,
  requestId: r.request_id,
  runId: r.run_id,
  userId: r.user_id,
  fields: JSON.parse(r.fields) as Record<string, unknown>,
});

export function opsRouter({ db, sessions, now, spendCapUsd }: OpsDeps): Router {
  const router = Router();
  const ops = requireRole(sessions, 'admin', 'observer');

  router.get('/v1/ops/runs', ops, (req, res) => {
    const q = str(req.query.q).trim();
    const to = isoOr(req.query.to, new Date(now().getTime() + 60_000));
    const from = isoOr(req.query.from, new Date(0));
    const runIds = q
      ? (
          db
            .prepare(
              `SELECT DISTINCT run_id FROM spans WHERE run_id = ?
               UNION SELECT DISTINCT run_id FROM logs WHERE request_id = ? AND run_id IS NOT NULL`,
            )
            .all(q, q) as { run_id: string }[]
        ).map((r) => r.run_id)
      : null;
    const rows = db
      .prepare(
        `SELECT run_id AS runId, MIN(started_at) AS startedAt, MAX(ended_at) AS endedAt,
           SUM(CASE WHEN kind = 'run' THEN ms ELSE 0 END) AS ms,
           MIN(CASE WHEN kind = 'run' THEN ok ELSE 1 END) AS ok,
           MAX(CASE WHEN kind = 'run' AND name = 'build'
                    AND json_extract(attrs, '$.built') = 1 THEN 1 ELSE 0 END) AS built,
           SUM(kind = 'model') AS modelCalls, SUM(kind = 'tool') AS toolCalls,
           SUM(kind = 'repair') AS repairs,
           MAX(kind = 'save' AND ok = 1) AS saved,
           TOTAL(CASE WHEN kind = 'model' THEN json_extract(attrs, '$.costUsd') END) AS costUsd,
           MAX(CASE WHEN kind = 'run' THEN json_extract(attrs, '$.limitReached') END) AS limitReached,
           MAX(CASE WHEN kind = 'run' THEN json_extract(attrs, '$.error') END) AS error,
           MAX(CASE WHEN kind = 'run' THEN json_extract(attrs, '$.userId') END) AS userId,
           MAX(CASE WHEN kind = 'run' THEN json_extract(attrs, '$.groupId') END) AS groupId
         FROM spans
         WHERE ended_at >= ? AND started_at < ?
           AND (? IS NULL OR run_id IN (SELECT value FROM json_each(?)))
         GROUP BY run_id
         -- Agent runs only: a manual plan's Save also writes spans.
         HAVING SUM(kind = 'run') > 0
         ORDER BY startedAt DESC LIMIT 200`,
      )
      .all(from, to, runIds && JSON.stringify(runIds), runIds && JSON.stringify(runIds)) as Record<
      string,
      unknown
    >[];
    const runs = rows.map((r) => ({
      ...r,
      ok: r.ok === 1,
      built: r.built === 1,
      saved: r.saved === 1,
    }));
    res.json({ runs });
  });

  router.get('/v1/ops/runs/:runId', ops, (req, res) => {
    const runId = str(req.params.runId);
    const spans = spansOf(db, runId);
    if (spans.length === 0) {
      sendProblem(res, 'not-found', 'No run with this id.');
      return;
    }
    const logs = (
      db
        .prepare(
          `SELECT * FROM logs WHERE run_id = ? OR request_id IN (
             SELECT DISTINCT request_id FROM logs WHERE run_id = ? AND request_id IS NOT NULL)
           ORDER BY id LIMIT 1000`,
        )
        .all(runId, runId) as unknown as LogRow[]
    ).map(logView);
    res.json({ runId, spans, logs });
  });

  router.get('/v1/ops/logs', ops, (req, res) => {
    const q = str(req.query.q).trim();
    const event = str(req.query.event).trim();
    const rows = db
      .prepare(
        `SELECT * FROM logs
         WHERE (:q = '' OR request_id = :q OR run_id = :q)
           AND (:event = '' OR event LIKE :event || '%')
         ORDER BY id DESC LIMIT 500`,
      )
      .all({ q, event }) as unknown as LogRow[];
    res.json({ logs: rows.map(logView) });
  });

  router.get('/v1/ops/metrics', ops, (req, res) => {
    const w = str(req.query.window) || '24h';
    if (!(w in WINDOWS)) {
      sendProblem(res, 'validation', 'window must be 24h or 7d.', {
        errors: [{ pointer: '/window', detail: 'must be 24h or 7d' }],
      });
      return;
    }
    res.json(metrics(db, now(), w as Window, spendCapUsd));
  });

  // One row per plan opened: when, when (if) it was saved, the seconds
  // between, the edits and the saves the validator blocked. An agent attempt
  // whose propose failed deletes its draft; it comes from its plan.opened line
  // instead, marked failed, so failures are not lost from the comparison. The
  // person is a user id; the names stay out (trap 2).
  router.get('/v1/ops/plan-sessions', ops, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT * FROM (
           SELECT 'run_' || d.id AS runId, d.mode, d.owner_id AS userId, d.group_id AS groupId,
             json_extract(d.request, '$.date') AS date, d.created_at AS openedAt,
             p.saved_at AS savedAt, p.id AS planId, d.edits,
             d.violations_blocked AS violationsBlocked, 0 AS failed
           FROM drafts d LEFT JOIN plans p ON p.draft_id = d.id
           UNION ALL
           SELECT l.run_id, json_extract(l.fields, '$.mode'), json_extract(l.fields, '$.person'),
             json_extract(l.fields, '$.groupId'), NULL, l.time, NULL, NULL, 0, 0, 1
           FROM logs l
           WHERE l.event = 'plan.opened'
             AND json_extract(l.fields, '$.draftId') NOT IN (SELECT id FROM drafts))
         ORDER BY openedAt DESC LIMIT 500`,
      )
      .all() as { openedAt: string; savedAt: string | null; failed: number }[];
    res.json({
      sessions: rows.map((r) => ({
        ...r,
        failed: r.failed === 1,
        saved: r.savedAt !== null,
        seconds: r.savedAt ? (Date.parse(r.savedAt) - Date.parse(r.openedAt)) / 1000 : null,
      })),
    });
  });

  router.get('/v1/ops/alerts', ops, (_req, res) => {
    res.json({ slo: sloStatus(db, now()), history: alertHistory(db) });
  });

  return router;
}
