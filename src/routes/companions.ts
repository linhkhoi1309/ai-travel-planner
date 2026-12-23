// Travel companions (brief section 4, part 10):
//   GET    /v1/companions/me            {optIn}
//   PUT    /v1/companions/me            {optIn: boolean}
//   GET    /v1/companions               opted-in others with an AI match score
//   GET    /v1/companions/blocked
//   POST   /v1/companions/:userId/block 204; DELETE unblocks
//   POST   /v1/companions/:userId/report {reason, note?}
//   GET    /v1/admin/user-reports       admin
// Blocks hide both people from each other. Others appear by name and
// interests, never by email.
import express, { Router, type Response } from 'express';
import { z } from 'zod';
import type { ModelClient } from '../agent/model.js';
import { parsePositiveId } from '../auth/caller.js';
import { currentUser, requireRole, requireUser } from '../auth/middleware.js';
import type { Sessions } from '../auth/sessions.js';
import { overlapScore, scoreMatch, type MatchScore } from '../companions/score.js';
import type { Db } from '../db.js';
import { silentLogger, type Logger } from '../obs/log.js';
import { sendProblem, zodFieldErrors } from '../problem.js';

const OptIn = z.object({ optIn: z.boolean() });
const Report = z.object({
  reason: z.enum(['spam', 'harassment', 'fake', 'unsafe', 'other']),
  note: z.string().trim().max(500, 'at most 500 characters').default(''),
});

const MAX_MATCHES = 30;
const param = (value: unknown): string => (typeof value === 'string' ? value : '');

export interface CompanionsDeps {
  db: Db;
  sessions: Sessions;
  model: ModelClient | undefined;
  now: () => Date;
  log?: Logger | undefined;
}

export function companionsRouter({
  db,
  sessions,
  model,
  now,
  log = silentLogger,
}: CompanionsDeps): Router {
  const router = Router();
  const auth = requireUser(sessions);
  const admin = requireRole(sessions, 'admin');
  const json = express.json({ limit: '10kb' });

  const optedIn = (userId: number) =>
    (
      db.prepare('SELECT opt_in FROM companion_profiles WHERE user_id = ?').get(userId) as
        { opt_in: number } | undefined
    )?.opt_in === 1;

  const interestsOf = (userId: number): string[] => {
    const row = db.prepare('SELECT interests FROM users WHERE id = ?').get(userId) as {
      interests: string;
    };
    return [...(JSON.parse(row.interests) as string[])].sort();
  };

  /**
   * The cached model score of a pair, or a new one when the lists changed. A
   * fallback score is never stored or read back, so the next list asks the
   * model again instead of keeping the overlap score after an outage.
   */
  const pairScore = async (me: number, other: number): Promise<MatchScore> => {
    const [a, b] = me < other ? [me, other] : [other, me];
    const ia = interestsOf(a);
    const ib = interestsOf(b);
    const key = `${ia.join(',')}|${ib.join(',')}`;
    const cached = db
      .prepare(
        `SELECT score, reason, source FROM companion_scores
         WHERE user_a = ? AND user_b = ? AND interests_key = ? AND source = 'model'`,
      )
      .get(a, b, key) as MatchScore | undefined;
    if (cached) return cached;
    const fresh =
      ia.length || ib.length
        ? await scoreMatch(model, ia, ib, (usage) =>
            // Counted in the month's spend (src/obs/metrics.ts).
            log.info('companion.model_call', { model: model?.model, ...usage }),
          )
        : overlapScore(ia, ib);
    if (fresh.source === 'fallback') return fresh;
    db.prepare(
      `INSERT INTO companion_scores (user_a, user_b, interests_key, score, reason, source, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_a, user_b) DO UPDATE SET interests_key = excluded.interests_key,
         score = excluded.score, reason = excluded.reason, source = excluded.source,
         created_at = excluded.created_at`,
    ).run(a, b, key, fresh.score, fresh.reason, fresh.source, now().toISOString());
    return fresh;
  };

  /** The other user of the path, or answers 400/404 and returns null. */
  const otherUser = (raw: unknown, me: number, res: Response): number | null => {
    const id = parsePositiveId(param(raw));
    if (id === null || !db.prepare('SELECT 1 FROM users WHERE id = ?').get(id)) {
      sendProblem(res, 'not-found', 'No such traveller.');
      return null;
    }
    if (id === me) {
      sendProblem(res, 'validation', 'That is you.', {
        errors: [{ pointer: '/userId', detail: 'is yourself' }],
      });
      return null;
    }
    return id;
  };

  router.get('/v1/companions/me', auth, (_req, res) => {
    res.json({ optIn: optedIn(currentUser(res).id) });
  });

  router.put('/v1/companions/me', auth, json, (req, res) => {
    const parsed = OptIn.safeParse(req.body);
    if (!parsed.success) {
      sendProblem(res, 'validation', 'Some fields are invalid.', {
        errors: zodFieldErrors(parsed.error),
      });
      return;
    }
    db.prepare(
      `INSERT INTO companion_profiles (user_id, opt_in, updated_at) VALUES (?, ?, ?)
       ON CONFLICT (user_id) DO UPDATE SET opt_in = excluded.opt_in, updated_at = excluded.updated_at`,
    ).run(currentUser(res).id, parsed.data.optIn ? 1 : 0, now().toISOString());
    res.json({ optIn: parsed.data.optIn });
  });

  router.get('/v1/companions', auth, async (_req, res, next) => {
    try {
      const me = currentUser(res).id;
      if (!optedIn(me)) {
        res.json({ optIn: false, matches: [] });
        return;
      }
      const others = db
        .prepare(
          `SELECT u.id AS userId, u.name FROM companion_profiles c JOIN users u ON u.id = c.user_id
           WHERE c.opt_in = 1 AND u.id <> :me
             AND NOT EXISTS (SELECT 1 FROM user_blocks b
               WHERE (b.blocker_id = :me AND b.blocked_id = u.id)
                  OR (b.blocker_id = u.id AND b.blocked_id = :me))
           ORDER BY c.updated_at DESC LIMIT ${MAX_MATCHES}`,
        )
        .all({ me }) as { userId: number; name: string }[];
      const matches = await Promise.all(
        others.map(async (o) => ({
          ...o,
          interests: interestsOf(o.userId),
          ...(await pairScore(me, o.userId)),
        })),
      );
      matches.sort((x, y) => y.score - x.score || x.userId - y.userId);
      res.json({ optIn: true, matches });
    } catch (err) {
      next(err);
    }
  });

  router.get('/v1/companions/blocked', auth, (_req, res) => {
    const blocked = db
      .prepare(
        `SELECT u.id AS userId, u.name, b.created_at AS blockedAt FROM user_blocks b
         JOIN users u ON u.id = b.blocked_id WHERE b.blocker_id = ? ORDER BY b.created_at DESC`,
      )
      .all(currentUser(res).id);
    res.json({ blocked });
  });

  router.post('/v1/companions/:userId/block', auth, (req, res) => {
    const me = currentUser(res).id;
    const other = otherUser(req.params.userId, me, res);
    if (other === null) return;
    db.prepare(
      'INSERT OR IGNORE INTO user_blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)',
    ).run(me, other, now().toISOString());
    res.status(204).end();
  });

  router.delete('/v1/companions/:userId/block', auth, (req, res) => {
    const me = currentUser(res).id;
    const other = otherUser(req.params.userId, me, res);
    if (other === null) return;
    db.prepare('DELETE FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?').run(me, other);
    res.status(204).end();
  });

  router.post('/v1/companions/:userId/report', auth, json, (req, res) => {
    const me = currentUser(res).id;
    const other = otherUser(req.params.userId, me, res);
    if (other === null) return;
    const parsed = Report.safeParse(req.body);
    if (!parsed.success) {
      sendProblem(res, 'validation', 'Some fields are invalid.', {
        errors: zodFieldErrors(parsed.error),
      });
      return;
    }
    const at = now().toISOString();
    const { lastInsertRowid } = db
      .prepare(
        'INSERT INTO user_reports (reporter_id, reported_id, reason, note, created_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(me, other, parsed.data.reason, parsed.data.note, at);
    res
      .status(201)
      .json({ id: Number(lastInsertRowid), reason: parsed.data.reason, createdAt: at });
  });

  router.get('/v1/admin/user-reports', admin, (_req, res) => {
    const reports = db
      .prepare(
        `SELECT r.id, a.name AS reporter, b.name AS reported, r.reported_id AS reportedId,
                r.reason, r.note, r.created_at AS createdAt
         FROM user_reports r JOIN users a ON a.id = r.reporter_id JOIN users b ON b.id = r.reported_id
         ORDER BY r.id DESC LIMIT 200`,
      )
      .all();
    res.json({ reports });
  });

  return router;
}
