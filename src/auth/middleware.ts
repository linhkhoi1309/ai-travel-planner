// Who is calling: the session from the cookie or the Bearer token. Routes that
// need a user use requireUser; the user is then in res.locals.user.
import type { RequestHandler, Response } from 'express';
import { sendProblem } from '../problem.js';
import { tokenFrom, type Role, type Sessions, type SessionUser } from './sessions.js';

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

/** requireUser, then 403 forbidden unless the user has one of `roles`. */
export function requireRole(sessions: Sessions, ...roles: Role[]): RequestHandler {
  const auth = requireUser(sessions);
  return (req, res, next) => {
    auth(req, res, () => {
      if (!roles.includes(currentUser(res).role)) {
        sendProblem(res, 'forbidden', `This needs one of these roles: ${roles.join(', ')}.`);
        return;
      }
      next();
    });
  };
}

export function currentUser(res: Response): SessionUser {
  return res.locals.user as SessionUser;
}
