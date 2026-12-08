// The seed of docs/contract/spending-cap.md, Appendix A: users 1–6, groups 1
// and 2, saved plans 1–3. createApp() loads it into its own in-memory database
// so the contract tests start from it. These users cannot sign in.
import { transaction, type Db } from './db.js';

const NO_PASSWORD = '!';

export function seedAppendixA(db: Db): void {
  transaction(db, () => {
    const user = db.prepare(
      'INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)',
    );
    for (let id = 1; id <= 6; id++) {
      user.run(
        id,
        `user${id}@appendix-a.invalid`,
        `User ${id}`,
        NO_PASSWORD,
        '2026-11-18T00:00:00.000Z',
      );
    }
    const group = db.prepare(
      'INSERT INTO groups (id, name, total_vnd, created_by, created_at) VALUES (?, ?, ?, ?, ?)',
    );
    const member = db.prepare(
      'INSERT INTO members (group_id, user_id, cap_vnd, cap_updated_at, joined_at) VALUES (?, ?, NULL, NULL, ?)',
    );
    const seedGroup = (id: number, totalVnd: number, userIds: number[]) => {
      group.run(id, `Group ${id}`, totalVnd, userIds[0]!, '2026-11-18T00:00:00.000Z');
      for (const userId of userIds) member.run(id, userId, '2026-11-18T00:00:00.000Z');
    };
    seedGroup(1, 4_000_000, [1, 2, 3, 4]);
    seedGroup(2, 2_000_000, [5]);

    const plan = db.prepare(
      "INSERT INTO plans (id, group_id, status, cost_per_member) VALUES (?, ?, 'saved', ?)",
    );
    plan.run(1, 1, JSON.stringify({ 1: 900_000, 2: 950_000, 3: 800_000, 4: 700_000 }));
    plan.run(2, 1, JSON.stringify({ 1: 600_000, 2: 600_000, 3: 600_000, 4: 600_000 }));
    plan.run(3, 2, JSON.stringify({ 5: 1_500_000 }));
  });
}
