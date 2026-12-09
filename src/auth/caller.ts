// Who is calling, for routes that keep the PA#2 contract's 401 rules. A real
// session (cookie or Bearer token) always works. The Appendix A stub token
// (`Bearer <userId>`) works only when `stub` is on, which createApp() turns on
// for its seeded test database and never for a database passed in (production).
import type { Request } from 'express';
import type { Db } from '../db.js';
import { tokenFrom, type Sessions } from './sessions.js';

const POSITIVE_INT = /^[1-9][0-9]*$/;

export function parsePositiveId(raw: string | undefined): number | null {
  if (raw === undefined || !POSITIVE_INT.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) ? id : null;
}

export type CallerResolver = (req: Request) => number | null;

export function callerResolver(db: Db, sessions: Sessions, stub: boolean): CallerResolver {
  return (req) => {
    const token = tokenFrom(req);
    if (token === null) return null;
    const user = sessions.find(token);
    if (user) return user.id;
    if (!stub) return null;
    // Appendix A: RFC 9110 section 11, scheme case-insensitive, 1*SP before the
    // token, the token written like a path id.
    const match = /^Bearer +(\S+)$/i.exec(req.get('authorization')?.trim() ?? '');
    const id = parsePositiveId(match?.[1]);
    if (id === null) return null;
    return db.prepare('SELECT 1 FROM users WHERE id = ?').get(id) ? id : null;
  };
}
