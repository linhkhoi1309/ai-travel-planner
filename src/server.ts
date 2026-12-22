import { createModelClient } from './agent/anthropic.js';
import { fileRunLog } from './agent/runLog.js';
import { createApp } from './app.js';
import { openDb } from './db.js';
import { seedDemo, seedRoles } from './seedDemo.js';
import { createForecastProvider } from './weather/openMeteo.js';

const port = Number(process.env.PORT ?? 3000);
const production = process.env.NODE_ENV === 'production';

const sessionSecret = process.env.SESSION_SECRET;
if (production && (!sessionSecret || sessionSecret.length < 32)) {
  console.error('SESSION_SECRET must be set (32+ characters) in production.');
  process.exit(1);
}

// Fetched once at boot to warm the cache: Open-Meteo can take over 10 s.
const forecast = createForecastProvider();
forecast.get().catch((err: unknown) => console.warn(`weather: ${String(err)}`));

const db = openDb(process.env.DATABASE_PATH ?? 'app.db');

// The four test accounts of PA3.md, created once (DEMO_PASSWORD is a Railway variable).
const demoPassword = process.env.DEMO_PASSWORD;
if (demoPassword && seedDemo(db, demoPassword)) console.warn('Seeded the PA3 demo group.');
// The business, admin and observer accounts for PA#5 marking, same password.
if (demoPassword && seedRoles(db, demoPassword) > 0) console.warn('Seeded the role accounts.');

// The key stays here, in the backend; without it the agent routes answer 503.
const model = createModelClient();
if (!model) console.warn('ANTHROPIC_API_KEY is not set: the planning agent is off.');

createApp({
  db,
  sessionSecret,
  secureCookies: production,
  // Railway's edge writes the client's address here, over anything the client sent.
  clientIpHeader: production ? 'x-real-ip' : undefined,
  weather: () => forecast.get(),
  agent: model
    ? { model, onRunLog: fileRunLog(process.env.RUN_LOG_DIR ?? 'logs/runs') }
    : undefined,
}).listen(port, () => {
  console.warn(`AI Travel Planner API listening on http://localhost:${port}`);
});
