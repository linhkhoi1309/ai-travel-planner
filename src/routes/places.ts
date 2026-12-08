// GET /v1/places and GET /v1/places/:id: search and place detail with the
// menu. Public: browsing needs no account (PA#3 rubric, criterion 1).
import { Router } from 'express';
import { z } from 'zod';
import type { PlaceData } from '../data/types.js';
import { searchPlaces } from '../places/search.js';
import { sendProblem, zodFieldErrors } from '../problem.js';

const Weekday = z.enum(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);
const Hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'expected HH:MM, 00:00–23:59');
const Level = z.coerce.number().int().min(1).max(4);

const Query = z
  .object({
    category: z.string().min(1).optional(),
    district: z.string().min(1).optional(),
    price_level: Level.optional(),
    price_level_max: Level.optional(),
    q: z.string().optional(),
    interests: z.string().optional(),
    open_weekday: Weekday.optional(),
    open_time: Hhmm.optional(),
  })
  .superRefine((v, ctx) => {
    if ((v.open_weekday === undefined) !== (v.open_time === undefined)) {
      const missing = v.open_weekday === undefined ? 'open_weekday' : 'open_time';
      ctx.addIssue({
        code: 'custom',
        path: [missing],
        message: 'send open_weekday and open_time together',
      });
    }
  });

export function placesRouter(data: PlaceData): Router {
  const router = Router();

  router.get('/v1/places', (req, res) => {
    const parsed = Query.safeParse(req.query);
    if (!parsed.success) {
      const errors = zodFieldErrors(parsed.error);
      sendProblem(res, 'validation', `${errors.length} query parameter(s) are invalid`, {
        errors,
      });
      return;
    }
    const v = parsed.data;
    const places = searchPlaces(data, {
      category: v.category,
      district: v.district,
      price_level: v.price_level,
      price_level_max: v.price_level_max,
      q: v.q,
      interests: v.interests
        ?.split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      open_at:
        v.open_weekday && v.open_time ? { weekday: v.open_weekday, time: v.open_time } : undefined,
    });
    res.json({ count: places.length, places });
  });

  router.get('/v1/places/:id', (req, res) => {
    const place = data.places.get(req.params.id);
    if (!place) {
      sendProblem(res, 'place-not-found', `No place with id ${req.params.id}.`);
      return;
    }
    res.json({ place, menu: data.menuByPlace.get(place.id) ?? [] });
  });

  return router;
}
