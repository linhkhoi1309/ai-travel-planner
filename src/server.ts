import { createModelClient } from './agent/anthropic.js';
import { fileRunLog } from './agent/runLog.js';
import { createApp } from './app.js';
import { openDb } from './db.js';
import { openMeteo } from './weather/source.js';

const port = Number(process.env.PORT ?? 3000);
const production = process.env.NODE_ENV === 'production';

const sessionSecret = process.env.SESSION_SECRET;
if (production && (!sessionSecret || sessionSecret.length < 32)) {
  console.error('SESSION_SECRET must be set (32+ characters) in production.');
  process.exit(1);
}

const db = openDb(process.env.DATABASE_PATH ?? 'app.db');

// The key stays here, in the backend; without it the agent routes answer 503.
const model = createModelClient();
if (!model) console.warn('ANTHROPIC_API_KEY is not set: the planning agent is off.');

createApp({
  db,
  sessionSecret,
  secureCookies: production,
  weather: openMeteo(),
  agent: model
    ? { model, onRunLog: fileRunLog(process.env.RUN_LOG_DIR ?? 'logs/runs') }
    : undefined,
}).listen(port, () => {
  console.warn(`AI Travel Planner API listening on http://localhost:${port}`);
});
