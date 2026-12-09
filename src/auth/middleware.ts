// Who is calling: the session from the cookie or the Bearer token. Routes that
// need a user use requireUser; the user is then in res.locals.user.
import type { RequestHandler, Response } from 'express';
import { sendProblem } from '../problem.js';
import { tokenFrom, type Sessions, type SessionUser } from './sessions.js';

export function requireUser(sessions: Sessions): RequestHandler {
  return (req, res, next) => {
    const token = tokenFrom(req);
    const user = token === null ? null : sessions.find(token);
    if (!user) {
      res.set('WWW-Authenticate', 'Bearer');
      sendProblem(res, 'unauthenticated', 'Sign in, or send Authorization: Bearer <token>.');
      return;
    }
    res.locals.user = user;
    next();
  };
}

export function currentUser(res: Response): SessionUser {
  return res.locals.user as SessionUser;
}
