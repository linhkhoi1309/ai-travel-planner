import express, { type ErrorRequestHandler } from 'express';
import { sessionStore } from './auth/sessions.js';
import { defaultData } from './data/load.js';
import { openDb, type Db } from './db.js';
import type { PlaceData } from './data/types.js';
import { sendProblem } from './problem.js';
import { authRouter } from './routes/auth.js';
import { placesRouter } from './routes/places.js';
import { spendingCapRouter } from './routes/spendingCap.js';
import { createStore, type Store } from './store.js';

export interface AppOptions {
  store?: Store;
  now?: () => Date;
  /** Place data; defaults to data/, loaded once per process. */
  data?: PlaceData;
  /** SQLite database; defaults to a fresh in-memory one. */
  db?: Db;
  /** Key for the session token hashes (SESSION_SECRET). */
  sessionSecret?: string;
  /** Add Secure to the session cookie (production, behind HTTPS). */
  secureCookies?: boolean;
}

/** Builds an app with its own store, freshly seeded unless one is passed. */
export function createApp(options: AppOptions = {}) {
  const store = options.store ?? createStore();
  const now = options.now ?? (() => new Date());
  const data = options.data ?? defaultData();
  const db = options.db ?? openDb();
  const sessions = sessionStore(db, options.sessionSecret ?? 'dev-only-secret', now);
  const secureCookies = options.secureCookies ?? false;

  const app = express();

  // Mounted before express.json(): this route reads its own body so that
  // auth and ownership are checked before the JSON is parsed (contract 4.1).
  app.use(spendingCapRouter(store, now));

  app.use(express.json());

  app.use(placesRouter(data));
  app.use(authRouter({ db, sessions, data, secureCookies, now }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  const onError: ErrorRequestHandler = (err, _req, res, next) => {
    if (res.headersSent) {
      next(err);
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
    console.error(err);
    sendProblem(res, 'internal', 'Something went wrong on our side.');
  };
  app.use(onError);

  return app;
}
