import { createModelClient } from './agent/anthropic.js';
import { fileRunLog } from './agent/runLog.js';
import { createApp } from './app.js';
import { openDb } from './db.js';
import { createAlerter, discordNotifier, startAlerts, type Notify } from './obs/alerts.js';
import { createLogger, stdoutLogger } from './obs/log.js';
import { pruneObs } from './obs/retention.js';
import { seedDemo, seedRoles } from './seedDemo.js';
import { createForecastProvider } from './weather/openMeteo.js';

const port = Number(process.env.PORT ?? 3000);
const production = process.env.NODE_ENV === 'production';

const sessionSecret = process.env.SESSION_SECRET;
if (production && (!sessionSecret || sessionSecret.length < 32)) {
  stdoutLogger.error('server.config_invalid', { detail: 'SESSION_SECRET must be 32+ characters' });
  process.exit(1);
}

const db = openDb(process.env.DATABASE_PATH ?? 'app.db');
// Every log line goes to stdout (Railway's logs) and the logs table (/ops).
const log = createLogger({ db, write: (line) => process.stdout.write(line) });

// Fetched once at boot to warm the cache: Open-Meteo can take over 10 s.
const forecast = createForecastProvider();
forecast.get().catch((err: unknown) => log.warn('weather.fetch_failed', { error: String(err) }));

// The four test accounts of PA3.md, created once (DEMO_PASSWORD is a Railway variable).
const demoPassword = process.env.DEMO_PASSWORD;
if (demoPassword && seedDemo(db, demoPassword)) log.info('seed.demo_group');
// The business, admin and observer accounts for PA#5 marking, same password.
if (demoPassword && seedRoles(db, demoPassword) > 0) log.info('seed.role_accounts');

// The key stays here, in the backend; without it the agent routes answer 503.
const model = createModelClient();
if (!model) log.warn('agent.off', { detail: 'ANTHROPIC_API_KEY is not set' });

const spendCap = Number(process.env.MODEL_SPEND_CAP_USD);

// The SLO alert, checked every minute. Without DISCORD_WEBHOOK_URL it still
// writes the alert history (/ops) and its log lines, with notified = 0.
const webhook = process.env.DISCORD_WEBHOOK_URL;
const notify: Notify | null = webhook ? discordNotifier(webhook) : null;
if (!webhook) log.warn('alert.no_channel', { detail: 'DISCORD_WEBHOOK_URL is not set' });
startAlerts(createAlerter({ db, now: () => new Date(), notify, log }), 60_000, log);

// Old log lines and spans go, so a flood of requests cannot fill the volume.
const prune = () => {
  try {
    const removed = pruneObs(db, new Date());
    if (removed.logs || removed.spans) log.info('obs.pruned', removed);
  } catch (err) {
    log.error('obs.prune_failed', { error: err });
  }
};
prune();
setInterval(prune, 3_600_000).unref();

createApp({
  db,
  log,
  sessionSecret,
  secureCookies: production,
  // Railway's edge writes the client's address here, over anything the client sent.
  clientIpHeader: production ? 'x-real-ip' : undefined,
  weather: () => forecast.get(),
  agent: model
    ? { model, onRunLog: fileRunLog(process.env.RUN_LOG_DIR ?? 'logs/runs') }
    : undefined,
  spendCapUsd: Number.isFinite(spendCap) && spendCap > 0 ? spendCap : null,
}).listen(port, () => {
  log.info('server.listening', { port });
});
