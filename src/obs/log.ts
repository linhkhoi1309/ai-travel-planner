// One JSON line per event, to stdout and the `logs` table (PA#5 criterion 3):
// {level, time, service, requestId, runId, userId, event, ...fields}. Names,
// emails, passwords, tokens and keys never get in: fields with such a key are
// dropped, and email addresses and model keys inside values are masked
// (trap 2; tests/obs.test.ts greps a whole plan's output for them).
import type { Db } from '../db.js';
import { logContext } from './context.js';

export type Level = 'info' | 'warn' | 'error';
export type Fields = Record<string, unknown>;

export interface Logger {
  info(event: string, fields?: Fields): void;
  warn(event: string, fields?: Fields): void;
  error(event: string, fields?: Fields): void;
}

export const SERVICE = 'atp-web';

/** Words of a key that may hold a person or a secret ("userName", "api_key"; not "inputTokens"). */
const BLOCKED_WORDS = new Set([
  'name',
  'email',
  'password',
  'passwd',
  'token',
  'secret',
  'key',
  'authorization',
  'cookie',
]);
const blockedKey = (key: string): boolean =>
  key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .some((word) => BLOCKED_WORDS.has(word));
const EMAIL = /[^\s@<>()[\],;:"']+@[^\s@<>()[\],;:"']+\.[^\s@<>()[\],;:"']+/gu;
const MODEL_KEY = /sk-ant-[\w-]+/g;

function clean(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return value.replace(EMAIL, '[email]').replace(MODEL_KEY, '[key]');
  if (value === null || typeof value !== 'object') return value;
  if (depth > 5) return '[deep]';
  if (value instanceof Error) return clean(value.message, depth + 1);
  if (Array.isArray(value)) return value.map((v) => clean(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    if (blockedKey(k)) continue;
    out[k] = clean(v, depth + 1);
  }
  return out;
}

/** The fields as they may be logged. */
export function safeFields(fields: Fields): Fields {
  return clean(fields) as Fields;
}

export interface LoggerOptions {
  /** Each line is also kept here (the deployment's SQLite), for /ops. */
  db?: Db | undefined;
  /** Where the JSON line goes; process.stdout on the server, nothing by default. */
  write?: ((line: string) => void) | undefined;
  now?: () => Date;
}

export function createLogger({ db, write, now = () => new Date() }: LoggerOptions = {}): Logger {
  const insert = db?.prepare(
    `INSERT INTO logs (time, level, event, request_id, run_id, user_id, fields)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  const emit = (level: Level, event: string, fields: Fields = {}) => {
    const ctx = logContext();
    const time = now().toISOString();
    const safe = safeFields(fields);
    const line = {
      level,
      time,
      service: SERVICE,
      ...(ctx.requestId ? { requestId: ctx.requestId } : {}),
      ...(ctx.runId ? { runId: ctx.runId } : {}),
      ...(ctx.userId !== undefined ? { userId: ctx.userId } : {}),
      event,
      ...safe,
    };
    try {
      write?.(`${JSON.stringify(line)}\n`);
      insert?.run(
        time,
        level,
        event,
        ctx.requestId ?? null,
        (safe.runId as string | undefined) ?? ctx.runId ?? null,
        ctx.userId ?? (typeof safe.userId === 'number' ? safe.userId : null),
        JSON.stringify(safe),
      );
    } catch {
      // A log line must never break the request that wrote it.
    }
  };
  return {
    info: (event, fields) => emit('info', event, fields),
    warn: (event, fields) => emit('warn', event, fields),
    error: (event, fields) => emit('error', event, fields),
  };
}

/** For code without a logger (tests that pass none): drops everything. */
export const silentLogger: Logger = { info: () => {}, warn: () => {}, error: () => {} };

/** Lines for stdout only, before the database is open (server start). */
export const stdoutLogger: Logger = createLogger({ write: (line) => process.stdout.write(line) });
