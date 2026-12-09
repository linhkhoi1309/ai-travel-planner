// SQLite through node:sqlite (built into Node 22, no native build). Holds
// users, sessions, groups, invites, drafts and saved plans; never the place
// data, which stays in data/ (brief section 3). On Railway the file is on a
// volume (DATABASE_PATH=/data/app.db); tests use a fresh in-memory database.
import { DatabaseSync } from 'node:sqlite';

/** Each step runs once, in order; the index of the last one run is the user_version. Only append. */
const MIGRATIONS: string[] = [
  `CREATE TABLE users (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     email TEXT NOT NULL UNIQUE COLLATE NOCASE,
     name TEXT NOT NULL,
     password_hash TEXT NOT NULL,
     interests TEXT NOT NULL DEFAULT '[]',
     visited_place_ids TEXT NOT NULL DEFAULT '[]',
     created_at TEXT NOT NULL
   );
   CREATE TABLE sessions (
     token_hash TEXT PRIMARY KEY,
     user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     expires_at TEXT NOT NULL
   );`,
  `CREATE TABLE groups (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     name TEXT NOT NULL,
     total_vnd INTEGER NOT NULL,
     created_by INTEGER NOT NULL REFERENCES users(id),
     created_at TEXT NOT NULL
   );
   CREATE TABLE members (
     group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
     user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     cap_vnd INTEGER,
     cap_updated_at TEXT,
     joined_at TEXT NOT NULL,
     PRIMARY KEY (group_id, user_id)
   );
   CREATE TABLE invites (
     token_hash TEXT PRIMARY KEY,
     group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
     created_by INTEGER NOT NULL REFERENCES users(id),
     expires_at TEXT NOT NULL
   );
   -- Saved plans only: a draft becomes a row here at Save, never before.
   -- cost_per_member is {"<userId>": vnd}, read by the spending-cap route.
   CREATE TABLE plans (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
     status TEXT NOT NULL CHECK (status IN ('saved', 'needs-revalidation')),
     cost_per_member TEXT NOT NULL
   );`,
];

export type Db = DatabaseSync;

export function openDb(path = ':memory:'): Db {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON;');
  if (path !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  migrate(db);
  return db;
}

function migrate(db: Db): void {
  const { user_version: done } = db.prepare('PRAGMA user_version').get() as {
    user_version: number;
  };
  for (let i = done; i < MIGRATIONS.length; i++) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[i]!);
      db.exec(`PRAGMA user_version = ${i + 1}`);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}

/** Runs `fn` in one transaction. */
export function transaction<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
