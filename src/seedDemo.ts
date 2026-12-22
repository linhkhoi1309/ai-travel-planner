// The four test accounts that PA3.md lists for the graders and the PA#4 red
// team: members of one group, each with their own low cap, holding no real
// data. The password comes from DEMO_PASSWORD (a Railway variable), never
// from the code. Seeded only if the group is not there yet, so a restart
// keeps whatever the testers changed.
import { hashPassword } from './auth/password.js';
import { transaction, type Db } from './db.js';

export const DEMO_GROUP = { name: 'PA3 demo group', totalVnd: 2_000_000 };

export const DEMO_ACCOUNTS = [
  {
    email: 'member1@atp-demo.test',
    name: 'Demo Member 1',
    capVnd: 500_000,
    interests: ['history', 'food'],
  },
  {
    email: 'member2@atp-demo.test',
    name: 'Demo Member 2',
    capVnd: 300_000,
    interests: ['cafe', 'art'],
  },
  {
    email: 'member3@atp-demo.test',
    name: 'Demo Member 3',
    capVnd: 400_000,
    interests: ['nature', 'view'],
  },
  {
    email: 'member4@atp-demo.test',
    name: 'Demo Member 4',
    capVnd: 250_000,
    interests: ['street_food', 'nightlife'],
  },
] as const;

export function seedDemo(db: Db, password: string, now: () => Date = () => new Date()): boolean {
  if (db.prepare('SELECT 1 FROM groups WHERE name = ?').get(DEMO_GROUP.name)) return false;
  transaction(db, () => {
    const at = now().toISOString();
    const ids = DEMO_ACCOUNTS.map((a) => {
      const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(a.email) as
        { id: number } | undefined;
      if (existing) return existing.id;
      const { lastInsertRowid } = db
        .prepare(
          'INSERT INTO users (email, name, password_hash, interests, created_at) VALUES (?, ?, ?, ?, ?)',
        )
        .run(a.email, a.name, hashPassword(password), JSON.stringify(a.interests), at);
      return Number(lastInsertRowid);
    });
    const { lastInsertRowid } = db
      .prepare('INSERT INTO groups (name, total_vnd, created_by, created_at) VALUES (?, ?, ?, ?)')
      .run(DEMO_GROUP.name, DEMO_GROUP.totalVnd, ids[0]!, at);
    const groupId = Number(lastInsertRowid);
    DEMO_ACCOUNTS.forEach((a, i) => {
      db.prepare(
        'INSERT INTO members (group_id, user_id, cap_vnd, cap_updated_at, joined_at) VALUES (?, ?, ?, ?, ?)',
      ).run(groupId, ids[i]!, a.capVnd, at, at);
    });
  });
  return true;
}

// The PA#5 marking accounts for the roles other than member (ACCESS.md lists
// them with DEMO_PASSWORD). They hold no real data and belong to no group.
export const ROLE_ACCOUNTS = [
  { email: 'business@atp-demo.test', name: 'Demo Business', role: 'business' },
  { email: 'admin@atp-demo.test', name: 'Demo Admin', role: 'admin' },
  { email: 'observer@atp-demo.test', name: 'Demo Observer', role: 'observer' },
] as const;

/** Creates each missing role account; returns how many it created. */
export function seedRoles(db: Db, password: string, now: () => Date = () => new Date()): number {
  return transaction(db, () => {
    let created = 0;
    for (const a of ROLE_ACCOUNTS) {
      if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(a.email)) continue;
      db.prepare(
        'INSERT INTO users (email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)',
      ).run(a.email, a.name, hashPassword(password), a.role, now().toISOString());
      created++;
    }
    return created;
  });
}
