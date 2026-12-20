// Sessions: a random 256-bit token goes to the client (cookie or Bearer); the
// database keeps only its HMAC under SESSION_SECRET, so a copy of the table
// cannot sign anyone in.
import { createHmac, randomBytes } from 'node:crypto';
import type { Request, Response } from 'express';
import type { Db } from '../db.js';

export const SESSION_COOKIE = 'atp_session';
const SESSION_DAYS = 30;
const TOKEN = /^[0-9a-f]{64}$/;

export const ROLES = ['member', 'business', 'admin', 'observer'] as const;
export type Role = (typeof ROLES)[number];

export interface SessionUser {
  id: number;
  email: string;
  name: string;
  role: Role;
}

export interface Sessions {
  create(userId: number): string;
  find(token: string): SessionUser | null;
  delete(token: string): void;
}

export function sessionStore(db: Db, secret: string, now: () => Date): Sessions {
  const digest = (token: string) => createHmac('sha256', secret).update(token).digest('hex');
  return {
    create(userId) {
      const token = randomBytes(32).toString('hex');
      const expires = new Date(now().getTime() + SESSION_DAYS * 86_400_000).toISOString();
      db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(
        digest(token),
        userId,
        expires,
      );
      return token;
    },
    find(token) {
      if (!TOKEN.test(token)) return null;
      const row = db
        .prepare(
          `SELECT u.id, u.email, u.name, u.role, s.expires_at FROM sessions s
           JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`,
        )
        .get(digest(token)) as (SessionUser & { expires_at: string }) | undefined;
      if (!row || row.expires_at <= now().toISOString()) return null;
      return { id: row.id, email: row.email, name: row.name, role: row.role };
    },
    delete(token) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(digest(token));
    },
  };
}

/** The session token from the cookie, or else from `Authorization: Bearer <token>`. */
export function tokenFrom(req: Request): string | null {
  const cookies = req.get('cookie');
  if (cookies) {
    for (const part of cookies.split(';')) {
      const eq = part.indexOf('=');
      if (eq !== -1 && part.slice(0, eq).trim() === SESSION_COOKIE) {
        // Taken as is: our tokens are hex, and decoding a stray `%` threw a
        // URIError that became a 500 instead of a 401.
        return part.slice(eq + 1).trim();
      }
    }
  }
  const match = /^Bearer +(\S+)$/i.exec(req.get('authorization')?.trim() ?? '');
  return match?.[1] ?? null;
}

export function setSessionCookie(res: Response, token: string, secure: boolean): void {
  res.append(
    'Set-Cookie',
    `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86_400}${secure ? '; Secure' : ''}`,
  );
}

export function clearSessionCookie(res: Response, secure: boolean): void {
  res.append(
    'Set-Cookie',
    `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`,
  );
}
