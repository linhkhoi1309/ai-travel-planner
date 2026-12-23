import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type ErrorRequestHandler } from 'express';
import { callerResolver } from './auth/caller.js';
import { DEFAULT_LOGIN_LIMITS, type LoginLimits } from './auth/loginLimit.js';
import { sessionStore } from './auth/sessions.js';
import { defaultData } from './data/load.js';
import { openDb, type Db } from './db.js';
import { groupsRepo } from './groups/repo.js';
import type { PlaceData } from './data/types.js';
import { sendProblem } from './problem.js';
import { authRouter } from './routes/auth.js';
import { draftsRouter, type AgentOptions } from './routes/drafts.js';
import { groupsRouter } from './routes/groups.js';
import { placesRouter } from './routes/places.js';
import { seedAppendixA } from './seed.js';
import { WeatherUnavailableError } from './weather/openMeteo.js';
import { noForecast, type WeatherProvider } from './weather/source.js';
import { spendingCapRouter } from './routes/spendingCap.js';
import { yourPlacesRouter } from './routes/yourPlaces.js';
import { postsRouter } from './routes/posts.js';
import { companionsRouter } from './routes/companions.js';
import { reportsRouter } from './routes/reports.js';
import { resolveVersion, type Version } from './version.js';
import { requestContext } from './obs/http.js';
import { createLogger, type Logger } from './obs/log.js';
import { opsRouter } from './routes/ops.js';

export interface AppOptions {
  now?: () => Date;
  /** Place data; defaults to data/, loaded once per process. */
  data?: PlaceData;
  /**
   * SQLite database. Without one, the app gets a fresh in-memory database
   * seeded from contract Appendix A, with the Appendix A stub token on, so
   * each contract test starts clean. A database passed in (production) never
   * gets the seed or the stub.
   */
  db?: Db;
  /** Key for the session token hashes (SESSION_SECRET). */
  sessionSecret?: string;
  /** Add Secure to the session cookie (production, behind HTTPS). */
  secureCookies?: boolean;
  /** Failed sign-ins allowed in 15 minutes; the next is 429. */
  loginLimits?: LoginLimits;
  /**
   * The header that holds the client's address, only behind a host that
   * overwrites it (X-Real-IP on Railway). Without it the socket address is used.
   */
  clientIpHeader?: string | undefined;
  /**
   * The planning agent. Without it the agent routes answer 503. Tests pass a
   * fake model; only server.ts passes the real client, so no test can reach it.
   */
  agent?: AgentOptions | undefined;
  /** Rain forecast for the tools and the validator; defaults to none (V5 never applies). */
  weather?: WeatherProvider;
  /** The built screens (web/dist); served only if the folder exists. */
  webDir?: string;
  /** What GET /version answers; defaults to the host variable or .git (src/version.ts). */
  version?: Version;
  /** Log lines (src/obs/log.ts); defaults to the logs table of `db` only, nothing on stdout. */
  log?: Logger;
  /** MODEL_SPEND_CAP_USD, shown on the dashboard against this month's spend. */
  spendCapUsd?: number | null;
}

const DEFAULT_WEB_DIR = fileURLToPath(new URL('../web/dist/', import.meta.url));
const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));

export function createApp(options: AppOptions = {}) {
  const now = options.now ?? (() => new Date());
  const data = options.data ?? defaultData();
  const stub = options.db === undefined;
  const db = options.db ?? openDb();
  if (stub) seedAppendixA(db);
  const sessions = sessionStore(db, options.sessionSecret ?? 'dev-only-secret', now);
  const secureCookies = options.secureCookies ?? false;
  const groups = groupsRepo(db, now);
  const log = options.log ?? createLogger({ db, now });

  const app = express();
  app.disable('x-powered-by');
  // First: every request gets an id (X-Request-Id) that its log lines carry.
  app.use(requestContext(log));
  app.use((_req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'same-origin',
    });
    next();
  });

  // First, and with no body parser in front: this route reads its own body so
  // that auth and ownership are checked before the JSON is parsed (contract
  // 4.1). The other routers mount express.json() on their own routes only.
  app.use(spendingCapRouter({ db, groups, caller: callerResolver(db, sessions, stub), now }));

  app.use(placesRouter(data));
  app.use(
    authRouter({
      db,
      sessions,
      data,
      secureCookies,
      now,
      loginLimits: options.loginLimits ?? DEFAULT_LOGIN_LIMITS,
      clientIpHeader: options.clientIpHeader,
    }),
  );
  app.use(groupsRouter(groups, sessions));
  app.use(yourPlacesRouter({ db, sessions, data, now }));
  app.use(postsRouter({ db, sessions, data, now }));
  app.use(companionsRouter({ db, sessions, model: options.agent?.model, now, log }));
  app.use(reportsRouter({ db, sessions, data, now, onRunLog: options.agent?.onRunLog, log }));
  app.use(
    draftsRouter({
      db,
      groups,
      sessions,
      data,
      weather: options.weather ?? noForecast,
      agent: options.agent,
      now,
      log,
    }),
  );
  app.use(opsRouter({ db, sessions, now, spendCapUsd: options.spendCapUsd ?? null }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  const version = options.version ?? resolveVersion(process.env, REPO_ROOT, now());
  app.get('/version', (_req, res) => {
    res.json(version);
  });

  // An unknown API path is a problem, never the page.
  app.use('/v1', (req, res) => {
    sendProblem(res, 'not-found', `No route for ${req.method} ${req.originalUrl}.`);
  });

  // The screens, same origin (so the session cookie needs no CORS); any
  // other GET gets index.html, so links like /join/<token> open the app.
  const webDir = options.webDir ?? DEFAULT_WEB_DIR;
  if (existsSync(join(webDir, 'index.html'))) {
    app.use(express.static(webDir, { index: 'index.html' }));
    app.get('/{*path}', (_req, res) => {
      res.sendFile(join(webDir, 'index.html'));
    });
  }

  const onError: ErrorRequestHandler = (err, _req, res, next) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    // No forecast: never plan or save as if it were dry (V5).
    if (err instanceof WeatherUnavailableError) {
      sendProblem(
        res,
        'weather-unavailable',
        'No weather forecast right now; try again in a minute.',
      );
      return;
    }
    // Body parser errors on the JSON routes are the client's, not ours.
    const type = (err as { type?: unknown }).type;
    if (type === 'entity.parse.failed') {
      sendProblem(res, 'invalid-json', 'The request body is not valid JSON.');
      return;
    }
    if (type === 'entity.too.large') {
      sendProblem(res, 'payload-too-large', 'The request body is too large.');
      return;
    }
    log.error('http.unhandled_error', { error: err, stack: (err as Error).stack });
    sendProblem(res, 'internal', 'Something went wrong on our side.');
  };
  app.use(onError);

  return app;
}
