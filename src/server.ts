import { createApp } from './app.js';
import { openDb } from './db.js';

const port = Number(process.env.PORT ?? 3000);
const production = process.env.NODE_ENV === 'production';

const sessionSecret = process.env.SESSION_SECRET;
if (production && (!sessionSecret || sessionSecret.length < 32)) {
  console.error('SESSION_SECRET must be set (32+ characters) in production.');
  process.exit(1);
}

const db = openDb(process.env.DATABASE_PATH ?? 'app.db');

createApp({ db, sessionSecret, secureCookies: production }).listen(port, () => {
  console.warn(`AI Travel Planner API listening on http://localhost:${port}`);
});
