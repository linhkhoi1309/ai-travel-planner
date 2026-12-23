// Report a problem (brief section 4, part 8):
//   POST /v1/plans/:planId/reports  {stopIndex, kind, note?}  a member of the group
//   GET  /v1/reports                your groups' reports; admin and observer: all
//   GET  /v1/runs/:runId/reports    the reports on the plan one run made
// A report carries the id of the agent run that made the plan (run_<draftId>)
// and adds a 'report' line to that run's log, without who reported.
import express, { Router } from 'express';
import { z } from 'zod';
import type { RunLogRecord } from '../agent/loop.js';
import { parsePositiveId } from '../auth/caller.js';
import { currentUser, requireUser } from '../auth/middleware.js';
import type { Sessions } from '../auth/sessions.js';
import type { Db } from '../db.js';
import type { PlaceData } from '../data/types.js';
import { silentLogger, type Logger } from '../obs/log.js';
import { sendProblem, zodFieldErrors } from '../problem.js';

const param = (value: unknown): string => (typeof value === 'string' ? value : '');

const NewReport = z.object({
  stopIndex: z.number().int('must be a whole number').min(0, 'is not a stop of this plan'),
  kind: z.enum(['closed', 'wrong_price', 'too_far', 'bad_fit']),
  note: z.string().trim().max(500, 'at most 500 characters').default(''),
});

export interface ReportsDeps {
  db: Db;
  sessions: Sessions;
  data: PlaceData;
  now: () => Date;
  onRunLog?: ((record: RunLogRecord) => void) | undefined;
  log?: Logger | undefined;
}

interface ReportRow {
  id: number;
  planId: number;
  groupId: number;
  groupName: string;
  stopIndex: number;
  placeId: string;
  kind: string;
  note: string;
  runId: string | null;
  reporter: string;
  createdAt: string;
}

const SELECT = `
  SELECT r.id, r.plan_id AS planId, r.group_id AS groupId, g.name AS groupName,
         r.stop_index AS stopIndex, r.place_id AS placeId, r.kind, r.note, r.run_id AS runId,
         u.name AS reporter, r.created_at AS createdAt
  FROM stop_reports r JOIN users u ON u.id = r.reporter_id JOIN groups g ON g.id = r.group_id`;

/** Reports the caller may see: every one for admin/observer, else their groups'. */
const SCOPE = `(:all = 1 OR r.group_id IN (SELECT group_id FROM members WHERE user_id = :me))`;

export function reportsRouter({
  db,
  sessions,
  data,
  now,
  onRunLog,
  log = silentLogger,
}: ReportsDeps): Router {
  const router = Router();
  const auth = requireUser(sessions);
  const json = express.json({ limit: '10kb' });

  const shape = (r: ReportRow) => ({
    ...r,
    placeName: data.places.get(r.placeId)?.name ?? r.placeId,
  });

  const scope = (res: express.Response) => {
    const user = currentUser(res);
    return { me: user.id, all: user.role === 'admin' || user.role === 'observer' ? 1 : 0 };
  };

  router.post('/v1/plans/:planId/reports', auth, json, (req, res) => {
    const me = currentUser(res).id;
    const planId = parsePositiveId(param(req.params.planId));
    const plan =
      planId === null
        ? undefined
        : (db
            .prepare(
              `SELECT p.id, p.group_id, p.schedule, p.draft_id FROM plans p
               JOIN members m ON m.group_id = p.group_id AND m.user_id = ?
               WHERE p.id = ? AND p.schedule IS NOT NULL`,
            )
            .get(me, planId) as
            | { id: number; group_id: number; schedule: string; draft_id: string | null }
            | undefined);
    if (!plan) {
      sendProblem(res, 'not-found', 'No saved plan with this id is visible to you.');
      return;
    }
    const parsed = NewReport.safeParse(req.body);
    if (!parsed.success) {
      sendProblem(res, 'validation', 'Some fields are invalid.', {
        errors: zodFieldErrors(parsed.error),
      });
      return;
    }
    const { stopIndex, kind, note } = parsed.data;
    const stops = (JSON.parse(plan.schedule) as { stops: { place_id: string }[] }).stops;
    const stop = stops[stopIndex];
    if (!stop) {
      sendProblem(res, 'validation', 'Some fields are invalid.', {
        errors: [
          { pointer: '/stopIndex', detail: `is not a stop of this plan (0–${stops.length - 1})` },
        ],
      });
      return;
    }
    const runId = plan.draft_id ? `run_${plan.draft_id}` : null;
    const at = now().toISOString();
    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO stop_reports (plan_id, group_id, reporter_id, stop_index, place_id, kind, note, run_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(plan.id, plan.group_id, me, stopIndex, stop.place_id, kind, note, runId, at);
    const id = Number(lastInsertRowid);
    if (runId) {
      // The run's page in /ops shows this line; the note is free text and stays out.
      log.info('plan.reported', {
        runId,
        reportId: id,
        planId: plan.id,
        stopIndex,
        placeId: stop.place_id,
        kind,
      });
      onRunLog?.({
        type: 'report',
        runId,
        reportId: id,
        planId: plan.id,
        stopIndex,
        placeId: stop.place_id,
        kind,
      });
    }
    res.status(201).json({
      id,
      planId: plan.id,
      stopIndex,
      placeId: stop.place_id,
      kind,
      note,
      runId,
      createdAt: at,
    });
  });

  router.get('/v1/reports', auth, (_req, res) => {
    const rows = db
      .prepare(`${SELECT} WHERE ${SCOPE} ORDER BY r.id DESC LIMIT 200`)
      .all(scope(res)) as unknown as ReportRow[];
    res.json({ reports: rows.map(shape) });
  });

  router.get('/v1/runs/:runId/reports', auth, (req, res) => {
    const rows = db
      .prepare(`${SELECT} WHERE r.run_id = :runId AND ${SCOPE} ORDER BY r.id`)
      .all({ ...scope(res), runId: param(req.params.runId) }) as unknown as ReportRow[];
    res.json({ reports: rows.map(shape) });
  });

  return router;
}
