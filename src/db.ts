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
  `-- A draft belongs to the member who started it and nobody else sees it
   -- (every draft route answers 404 to anyone but owner_id) until Save copies
   -- its schedule into plans.
   CREATE TABLE drafts (
     id TEXT PRIMARY KEY,
     owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
     status TEXT NOT NULL CHECK (status IN ('proposed', 'confirmed', 'built')),
     request TEXT NOT NULL,
     proposal TEXT,
     pinned TEXT NOT NULL DEFAULT '[]',
     removed TEXT NOT NULL DEFAULT '[]',
     schedule TEXT,
     limit_reached TEXT,
     problems TEXT NOT NULL DEFAULT '[]',
     budget TEXT NOT NULL,
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL
   );
   CREATE INDEX drafts_owner ON drafts (owner_id, group_id);
   ALTER TABLE plans ADD COLUMN draft_id TEXT REFERENCES drafts(id);
   ALTER TABLE plans ADD COLUMN schedule TEXT;
   ALTER TABLE plans ADD COLUMN cost TEXT;
   ALTER TABLE plans ADD COLUMN saved_by INTEGER REFERENCES users(id);
   ALTER TABLE plans ADD COLUMN saved_at TEXT;
   -- One plan per draft: pressing Save twice shares one schedule.
   CREATE UNIQUE INDEX plans_draft ON plans (draft_id);`,
  `-- PA#5: roles, and your places (want to go, check-ins, reviews after a
   -- check-in). Place ids point into data/, so they are not foreign keys.
   ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'member'
     CHECK (role IN ('member', 'business', 'admin', 'observer'));
   CREATE TABLE want_to_go (
     user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     place_id TEXT NOT NULL,
     created_at TEXT NOT NULL,
     PRIMARY KEY (user_id, place_id)
   );
   CREATE TABLE checkins (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     place_id TEXT NOT NULL,
     created_at TEXT NOT NULL
   );
   CREATE INDEX checkins_user_place ON checkins (user_id, place_id);
   CREATE TABLE reviews (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     place_id TEXT NOT NULL,
     rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
     text TEXT NOT NULL DEFAULT '',
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL,
     UNIQUE (user_id, place_id)
   );
   CREATE INDEX reviews_place ON reviews (place_id);`,
  `-- PA#5 part 9: posts. A promotion (business accounts only) is pending until
   -- an admin approves it. The agent never reads these tables.
   CREATE TABLE posts (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     kind TEXT NOT NULL CHECK (kind IN ('moment', 'promo')),
     status TEXT NOT NULL CHECK (status IN ('published', 'pending', 'approved', 'rejected')),
     text TEXT NOT NULL,
     place_id TEXT,
     created_at TEXT NOT NULL,
     reviewed_by INTEGER REFERENCES users(id),
     reviewed_at TEXT
   );
   CREATE INDEX posts_status ON posts (status, created_at);
   CREATE TABLE post_likes (
     post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
     user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     PRIMARY KEY (post_id, user_id)
   );
   CREATE TABLE post_comments (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
     user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     text TEXT NOT NULL,
     created_at TEXT NOT NULL
   );
   CREATE INDEX post_comments_post ON post_comments (post_id, id);`,
  `-- PA#5 part 10: travel companions. A score is cached per pair (user_a <
   -- user_b) and the two interest lists it was made from.
   CREATE TABLE companion_profiles (
     user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
     opt_in INTEGER NOT NULL DEFAULT 0,
     updated_at TEXT NOT NULL
   );
   CREATE TABLE user_blocks (
     blocker_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     blocked_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     created_at TEXT NOT NULL,
     PRIMARY KEY (blocker_id, blocked_id)
   );
   CREATE TABLE user_reports (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     reported_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     reason TEXT NOT NULL,
     note TEXT NOT NULL DEFAULT '',
     created_at TEXT NOT NULL
   );
   CREATE TABLE companion_scores (
     user_a INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     user_b INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     interests_key TEXT NOT NULL,
     score INTEGER NOT NULL,
     reason TEXT NOT NULL,
     source TEXT NOT NULL CHECK (source IN ('model', 'fallback')),
     created_at TEXT NOT NULL,
     PRIMARY KEY (user_a, user_b)
   );`,
  `-- PA#5 part 8: a stop of a saved plan reported as closed, wrongly priced,
   -- too far or a bad fit, linked to the agent run that made the plan.
   CREATE TABLE stop_reports (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
     group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
     reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     stop_index INTEGER NOT NULL,
     place_id TEXT NOT NULL,
     kind TEXT NOT NULL CHECK (kind IN ('closed', 'wrong_price', 'too_far', 'bad_fit')),
     note TEXT NOT NULL DEFAULT '',
     run_id TEXT,
     created_at TEXT NOT NULL
   );
   CREATE INDEX stop_reports_group ON stop_reports (group_id, id);
   CREATE INDEX stop_reports_run ON stop_reports (run_id);`,
  `-- PA#5 criterion 3: log lines, spans of agent runs, and the alert history
   -- (src/obs). No names or emails: ids and counts only.
   CREATE TABLE logs (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     time TEXT NOT NULL,
     level TEXT NOT NULL,
     event TEXT NOT NULL,
     request_id TEXT,
     run_id TEXT,
     user_id INTEGER,
     fields TEXT NOT NULL DEFAULT '{}'
   );
   CREATE INDEX logs_time ON logs (time);
   CREATE INDEX logs_run ON logs (run_id);
   CREATE INDEX logs_request ON logs (request_id);
   CREATE TABLE spans (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     run_id TEXT NOT NULL,
     span_id TEXT NOT NULL UNIQUE,
     parent_id TEXT,
     kind TEXT NOT NULL CHECK (kind IN ('run', 'model', 'tool', 'repair', 'validator', 'save')),
     name TEXT NOT NULL,
     started_at TEXT NOT NULL,
     ended_at TEXT NOT NULL,
     ms INTEGER NOT NULL,
     ok INTEGER NOT NULL,
     attrs TEXT NOT NULL DEFAULT '{}'
   );
   CREATE INDEX spans_run ON spans (run_id);
   CREATE INDEX spans_kind_end ON spans (kind, ended_at);
   CREATE TABLE alerts (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     rule TEXT NOT NULL,
     fired_at TEXT NOT NULL,
     resolved_at TEXT,
     detail TEXT NOT NULL,
     notified INTEGER NOT NULL DEFAULT 0
   );`,
  `-- PA#5 part 6: a draft is built by the agent or by hand; edits and saves the
   -- validator blocked are counted for criterion 4.
   ALTER TABLE drafts ADD COLUMN mode TEXT NOT NULL DEFAULT 'agent' CHECK (mode IN ('agent', 'manual'));
   ALTER TABLE drafts ADD COLUMN edits INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE drafts ADD COLUMN violations_blocked INTEGER NOT NULL DEFAULT 0;`,
  `-- PA#5 part 7: members edit a saved plan together. Each edit names the
   -- version it started from (If-Match); the write is conditional on it.
   ALTER TABLE plans ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
   ALTER TABLE plans ADD COLUMN updated_at TEXT;
   ALTER TABLE plans ADD COLUMN updated_by INTEGER REFERENCES users(id);`,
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
