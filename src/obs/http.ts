// Every request runs in its own log context with a new request id, sent back
// as X-Request-Id. When an API request ends, one `http.request` line records
// the route pattern (never the raw path, which can hold an invite token), the
// status, the time and the caller's user id. A request the client gave up
// on (the tab closed during a slow build) is logged when the socket closes,
// with aborted: true.
import { randomBytes } from 'node:crypto';
import type { RequestHandler } from 'express';
import { logContext, withContext } from './context.js';
import type { Logger } from './log.js';

export function requestContext(log: Logger): RequestHandler {
  return (req, res, next) => {
    const requestId = `req_${randomBytes(8).toString('hex')}`;
    res.set('X-Request-Id', requestId);
    const started = process.hrtime.bigint();
    withContext({ requestId }, () => {
      if (req.path.startsWith('/v1/')) {
        // A listener runs outside this context; take the store (with the run
        // id a route may have set since) back in with it.
        const ctx = logContext();
        let logged = false;
        const done = (aborted: boolean) => {
          if (logged) return;
          logged = true;
          withContext(ctx, () => {
            const user = res.locals.user as { id?: number } | undefined;
            const route = req.route as { path?: unknown } | undefined;
            log[res.statusCode >= 500 ? 'error' : 'info']('http.request', {
              method: req.method,
              route: typeof route?.path === 'string' ? `${req.baseUrl}${route.path}` : '(no route)',
              status: res.statusCode,
              ms: Number((process.hrtime.bigint() - started) / 1_000_000n),
              ...(user?.id !== undefined ? { userId: user.id } : {}),
              ...(aborted ? { aborted: true } : {}),
            });
          });
        };
        res.on('finish', () => done(false));
        res.on('close', () => done(!res.writableFinished));
      }
      next();
    });
  };
}
