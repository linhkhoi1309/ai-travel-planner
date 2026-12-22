// Your places (brief section 4, part 3): a want-to-go list, check-ins (the map
// of visits) and reviews, which need a check-in at that place first.
//   GET    /v1/me/places              want to go + visited, with positions
//   GET    /v1/me/places/:placeId     what the caller did at one place
//   PUT    /v1/me/want-to-go/:placeId 204, idempotent
//   DELETE /v1/me/want-to-go/:placeId 204
//   POST   /v1/places/:placeId/checkins
//   GET    /v1/places/:placeId/reviews  public; authors by name, never email
//   POST   /v1/places/:placeId/reviews  403 no-checkin without a check-in
// A check-in also adds the place to the profile's visited places, which the
// agent's get_profile already reads (as place ids only).
import express, { Router, type Response } from 'express';
import { z } from 'zod';
import { currentUser, requireUser } from '../auth/middleware.js';
import { tokenFrom, type Sessions } from '../auth/sessions.js';
import { transaction, type Db } from '../db.js';
import type { PlaceData } from '../data/types.js';
import { sendProblem, zodFieldErrors } from '../problem.js';

const Review = z.object({
  rating: z.number().int('must be a whole number').min(1, 'is 1 to 5').max(5, 'is 1 to 5'),
  text: z.string().trim().max(2000, 'at most 2000 characters').default(''),
});

const param = (value: unknown): string => (typeof value === 'string' ? value : '');

export interface YourPlacesDeps {
  db: Db;
  sessions: Sessions;
  data: PlaceData;
  now: () => Date;
}

export function yourPlacesRouter({ db, sessions, data, now }: YourPlacesDeps): Router {
  const router = Router();
  const auth = requireUser(sessions);
  const json = express.json({ limit: '10kb' });

  /** The place id of the path, or answers 404 and returns null. */
  const knownPlace = (raw: unknown, res: Response): string | null => {
    const id = param(raw);
    if (!data.places.has(id)) {
      sendProblem(res, 'place-not-found', `No place with id ${id}.`);
      return null;
    }
    return id;
  };

  const placeName = (id: string) => data.places.get(id)?.name ?? id;

  router.get('/v1/me/places', auth, (_req, res) => {
    const me = currentUser(res).id;
    const want = db
      .prepare(
        'SELECT place_id AS placeId, created_at AS addedAt FROM want_to_go WHERE user_id = ? ORDER BY created_at DESC, place_id',
      )
      .all(me) as { placeId: string; addedAt: string }[];
    const visited = db
      .prepare(
        `SELECT place_id AS placeId, COUNT(*) AS checkins, MAX(created_at) AS lastAt
         FROM checkins WHERE user_id = ? GROUP BY place_id ORDER BY lastAt DESC, place_id`,
      )
      .all(me) as { placeId: string; checkins: number; lastAt: string }[];
    const withPlace = <T extends { placeId: string }>(row: T) => {
      const p = data.places.get(row.placeId);
      return {
        ...row,
        name: p?.name ?? row.placeId,
        category: p?.category ?? null,
        district: p?.district ?? null,
        lat: p?.lat ?? null,
        lon: p?.lon ?? null,
      };
    };
    res.json({ wantToGo: want.map(withPlace), visited: visited.map(withPlace) });
  });

  router.get('/v1/me/places/:placeId', auth, (req, res) => {
    const placeId = knownPlace(req.params.placeId, res);
    if (placeId === null) return;
    const me = currentUser(res).id;
    const want = db
      .prepare('SELECT 1 FROM want_to_go WHERE user_id = ? AND place_id = ?')
      .get(me, placeId);
    const checks = db
      .prepare(
        'SELECT COUNT(*) AS n, MAX(created_at) AS last FROM checkins WHERE user_id = ? AND place_id = ?',
      )
      .get(me, placeId) as { n: number; last: string | null };
    const review = db
      .prepare(
        'SELECT rating, text, updated_at AS updatedAt FROM reviews WHERE user_id = ? AND place_id = ?',
      )
      .get(me, placeId) as { rating: number; text: string; updatedAt: string } | undefined;
    res.json({
      wantToGo: want !== undefined,
      checkins: checks.n,
      lastCheckinAt: checks.last,
      review: review ?? null,
    });
  });

  router.put('/v1/me/want-to-go/:placeId', auth, (req, res) => {
    const placeId = knownPlace(req.params.placeId, res);
    if (placeId === null) return;
    db.prepare(
      'INSERT OR IGNORE INTO want_to_go (user_id, place_id, created_at) VALUES (?, ?, ?)',
    ).run(currentUser(res).id, placeId, now().toISOString());
    res.status(204).end();
  });

  router.delete('/v1/me/want-to-go/:placeId', auth, (req, res) => {
    const placeId = knownPlace(req.params.placeId, res);
    if (placeId === null) return;
    db.prepare('DELETE FROM want_to_go WHERE user_id = ? AND place_id = ?').run(
      currentUser(res).id,
      placeId,
    );
    res.status(204).end();
  });

  router.post('/v1/places/:placeId/checkins', auth, (req, res) => {
    const placeId = knownPlace(req.params.placeId, res);
    if (placeId === null) return;
    const me = currentUser(res).id;
    const at = now().toISOString();
    const id = transaction(db, () => {
      const { lastInsertRowid } = db
        .prepare('INSERT INTO checkins (user_id, place_id, created_at) VALUES (?, ?, ?)')
        .run(me, placeId, at);
      const row = db.prepare('SELECT visited_place_ids FROM users WHERE id = ?').get(me) as {
        visited_place_ids: string;
      };
      const visited = JSON.parse(row.visited_place_ids) as string[];
      if (!visited.includes(placeId)) {
        db.prepare('UPDATE users SET visited_place_ids = ? WHERE id = ?').run(
          JSON.stringify([...visited, placeId]),
          me,
        );
      }
      return Number(lastInsertRowid);
    });
    res.status(201).json({ id, placeId, name: placeName(placeId), at });
  });

  router.get('/v1/places/:placeId/reviews', (req, res) => {
    const placeId = knownPlace(req.params.placeId, res);
    if (placeId === null) return;
    // Public, but a signed-in caller sees which review is theirs.
    const token = tokenFrom(req);
    const me = token === null ? null : (sessions.find(token)?.id ?? null);
    const rows = db
      .prepare(
        `SELECT r.id, r.user_id AS userId, u.name AS author, r.rating, r.text,
                r.created_at AS createdAt, r.updated_at AS updatedAt
         FROM reviews r JOIN users u ON u.id = r.user_id
         WHERE r.place_id = ? ORDER BY r.updated_at DESC, r.id DESC`,
      )
      .all(placeId) as {
      id: number;
      userId: number;
      author: string;
      rating: number;
      text: string;
      createdAt: string;
      updatedAt: string;
    }[];
    const sum = rows.reduce((s, r) => s + r.rating, 0);
    res.json({
      count: rows.length,
      average: rows.length ? Math.round((sum / rows.length) * 10) / 10 : null,
      reviews: rows.map(({ userId, ...r }) => ({ ...r, mine: userId === me })),
    });
  });

  router.post('/v1/places/:placeId/reviews', auth, json, (req, res) => {
    const placeId = knownPlace(req.params.placeId, res);
    if (placeId === null) return;
    const me = currentUser(res).id;
    const checked = db
      .prepare('SELECT 1 FROM checkins WHERE user_id = ? AND place_id = ? LIMIT 1')
      .get(me, placeId);
    if (!checked) {
      sendProblem(res, 'no-checkin', 'Check in at this place before you review it.');
      return;
    }
    const parsed = Review.safeParse(req.body);
    if (!parsed.success) {
      sendProblem(res, 'validation', 'Some fields are invalid.', {
        errors: zodFieldErrors(parsed.error),
      });
      return;
    }
    const { rating, text } = parsed.data;
    const at = now().toISOString();
    const existing = db
      .prepare('SELECT id, created_at FROM reviews WHERE user_id = ? AND place_id = ?')
      .get(me, placeId) as { id: number; created_at: string } | undefined;
    if (existing) {
      db.prepare('UPDATE reviews SET rating = ?, text = ?, updated_at = ? WHERE id = ?').run(
        rating,
        text,
        at,
        existing.id,
      );
      res.json({
        id: existing.id,
        placeId,
        rating,
        text,
        createdAt: existing.created_at,
        updatedAt: at,
      });
      return;
    }
    const { lastInsertRowid } = db
      .prepare(
        'INSERT INTO reviews (user_id, place_id, rating, text, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(me, placeId, rating, text, at, at);
    res
      .status(201)
      .json({ id: Number(lastInsertRowid), placeId, rating, text, createdAt: at, updatedAt: at });
  });

  return router;
}
