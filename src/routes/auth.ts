// Sign-in and the caller's profile: POST /v1/auth/register|login|logout,
// GET /v1/me, GET|PUT /v1/me/profile. Email + password (scrypt); the session
// is an httpOnly SameSite=Lax cookie, and the same token works as a Bearer
// token for curl. Names and emails stay here and never reach the model.
import express, { Router } from 'express';
import { z } from 'zod';
import { clientIp, loginLimiter, type LoginLimits } from '../auth/loginLimit.js';
import { currentUser, requireUser } from '../auth/middleware.js';
import { DUMMY_HASH, hashPassword, verifyPassword } from '../auth/password.js';
import {
  clearSessionCookie,
  setSessionCookie,
  tokenFrom,
  type Sessions,
} from '../auth/sessions.js';
import type { Db } from '../db.js';
import { INTERESTS } from '../data/interests.js';
import type { PlaceData } from '../data/types.js';
import { sendProblem, zodFieldErrors } from '../problem.js';

const Email = z.string().trim().toLowerCase().pipe(z.email().max(254));

const Register = z.object({
  email: Email,
  password: z.string().min(8, 'at least 8 characters').max(200),
  name: z.string().trim().min(1, 'is required').max(80),
});

const Login = z.object({ email: Email, password: z.string().min(1).max(200) });

export interface AuthDeps {
  db: Db;
  sessions: Sessions;
  data: PlaceData;
  secureCookies: boolean;
  now: () => Date;
  loginLimits: LoginLimits;
  /** The header our host puts the client's address in; undefined: use the socket. */
  clientIpHeader: string | undefined;
}

export function authRouter(deps: AuthDeps): Router {
  const { db, sessions, data, secureCookies, now } = deps;
  const router = Router();
  const limiter = loginLimiter(deps.loginLimits, now);
  const json = express.json({ limit: '10kb' });
  const auth = requireUser(sessions);

  const Profile = z.object({
    interests: z.array(z.enum(INTERESTS)).max(INTERESTS.length).default([]),
    visitedPlaceIds: z
      .array(z.string().refine((id) => data.places.has(id), 'is not a known place'))
      .max(200)
      .default([]),
  });

  router.post('/v1/auth/register', json, (req, res) => {
    const parsed = Register.safeParse(req.body);
    if (!parsed.success) {
      sendProblem(res, 'validation', 'Some fields are invalid.', {
        errors: zodFieldErrors(parsed.error),
      });
      return;
    }
    const { email, password, name } = parsed.data;
    const exists = db.prepare('SELECT 1 FROM users WHERE email = ?').get(email);
    if (exists) {
      sendProblem(res, 'email-taken', 'An account with this email already exists.');
      return;
    }
    const { lastInsertRowid } = db
      .prepare('INSERT INTO users (email, name, password_hash, created_at) VALUES (?, ?, ?, ?)')
      .run(email, name, hashPassword(password), now().toISOString());
    const id = Number(lastInsertRowid);
    const token = sessions.create(id);
    setSessionCookie(res, token, secureCookies);
    res.status(201).json({ user: { id, email, name }, token });
  });

  router.post('/v1/auth/login', json, (req, res) => {
    const parsed = Login.safeParse(req.body);
    const ip = clientIp(req, deps.clientIpHeader);
    const email = parsed.success ? parsed.data.email : null;
    // Before the password is hashed: a refused try costs nothing and learns nothing.
    const wait = limiter.retryAfter(ip, email);
    if (wait > 0) {
      res.set('Retry-After', String(wait));
      sendProblem(res, 'too-many-requests', 'Too many failed sign-ins; try again later.');
      return;
    }
    const row = parsed.success
      ? (db
          .prepare('SELECT id, email, name, role, password_hash FROM users WHERE email = ?')
          .get(parsed.data.email) as
          | { id: number; email: string; name: string; role: string; password_hash: string }
          | undefined)
      : undefined;
    // Hash even for an unknown email, so the answer time does not tell which emails exist.
    const ok = verifyPassword(
      parsed.success ? parsed.data.password : '',
      row?.password_hash ?? DUMMY_HASH,
    );
    if (!row || !ok) {
      limiter.failed(ip, email);
      sendProblem(res, 'invalid-credentials', 'The email or the password is wrong.');
      return;
    }
    limiter.succeeded(ip, row.email);
    const token = sessions.create(row.id);
    setSessionCookie(res, token, secureCookies);
    res.json({ user: { id: row.id, email: row.email, name: row.name, role: row.role }, token });
  });

  router.post('/v1/auth/logout', (req, res) => {
    const token = tokenFrom(req);
    if (token !== null) sessions.delete(token);
    clearSessionCookie(res, secureCookies);
    res.status(204).end();
  });

  const readProfile = (userId: number) => {
    const row = db
      .prepare('SELECT interests, visited_place_ids FROM users WHERE id = ?')
      .get(userId) as { interests: string; visited_place_ids: string };
    return {
      interests: JSON.parse(row.interests) as string[],
      visitedPlaceIds: JSON.parse(row.visited_place_ids) as string[],
    };
  };

  router.get('/v1/me', auth, (_req, res) => {
    const user = currentUser(res);
    res.json({ user, profile: readProfile(user.id) });
  });

  router.get('/v1/me/profile', auth, (_req, res) => {
    res.json(readProfile(currentUser(res).id));
  });

  router.put('/v1/me/profile', auth, json, (req, res) => {
    const parsed = Profile.safeParse(req.body);
    if (!parsed.success) {
      sendProblem(res, 'validation', 'Some fields are invalid.', {
        errors: zodFieldErrors(parsed.error),
      });
      return;
    }
    const interests = [...new Set(parsed.data.interests)];
    const visited = [...new Set(parsed.data.visitedPlaceIds)];
    db.prepare('UPDATE users SET interests = ?, visited_place_ids = ? WHERE id = ?').run(
      JSON.stringify(interests),
      JSON.stringify(visited),
      currentUser(res).id,
    );
    res.json({ interests, visitedPlaceIds: visited });
  });

  return router;
}
