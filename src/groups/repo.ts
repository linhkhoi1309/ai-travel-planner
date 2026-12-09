// Groups, members and invites in the database. Every read is scoped by the
// caller: a group someone is not a member of is the same as no group.
import { createHash, randomBytes } from 'node:crypto';
import { transaction, type Db } from '../db.js';

export interface GroupMember {
  userId: number;
  name: string;
  capVnd: number | null;
  capUpdatedAt: string | null;
}

export interface GroupRow {
  id: number;
  name: string;
  totalVnd: number;
}

const INVITE_DAYS = 7;

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export function groupsRepo(db: Db, now: () => Date) {
  const isMember = (groupId: number, userId: number) =>
    db.prepare('SELECT 1 FROM members WHERE group_id = ? AND user_id = ?').get(groupId, userId) !==
    undefined;

  const group = (groupId: number): GroupRow | undefined =>
    db.prepare('SELECT id, name, total_vnd AS totalVnd FROM groups WHERE id = ?').get(groupId) as
      GroupRow | undefined;

  const members = (groupId: number): GroupMember[] =>
    db
      .prepare(
        `SELECT m.user_id AS userId, u.name, m.cap_vnd AS capVnd, m.cap_updated_at AS capUpdatedAt
         FROM members m JOIN users u ON u.id = m.user_id
         WHERE m.group_id = ? ORDER BY m.joined_at, m.user_id`,
      )
      .all(groupId) as unknown as GroupMember[];

  return {
    isMember,
    group,
    members,

    /** The group if `userId` is a member of it, else undefined (unknown and not-a-member look the same). */
    visibleTo(groupId: number, userId: number): GroupRow | undefined {
      return isMember(groupId, userId) ? group(groupId) : undefined;
    },

    listFor(userId: number): GroupRow[] {
      return db
        .prepare(
          `SELECT g.id, g.name, g.total_vnd AS totalVnd FROM groups g
           JOIN members m ON m.group_id = g.id WHERE m.user_id = ? ORDER BY g.id`,
        )
        .all(userId) as unknown as GroupRow[];
    },

    create(userId: number, name: string, totalVnd: number): number {
      return transaction(db, () => {
        const at = now().toISOString();
        const { lastInsertRowid } = db
          .prepare(
            'INSERT INTO groups (name, total_vnd, created_by, created_at) VALUES (?, ?, ?, ?)',
          )
          .run(name, totalVnd, userId, at);
        const id = Number(lastInsertRowid);
        db.prepare('INSERT INTO members (group_id, user_id, joined_at) VALUES (?, ?, ?)').run(
          id,
          userId,
          at,
        );
        return id;
      });
    },

    createInvite(groupId: number, userId: number): { token: string; expiresAt: string } {
      const token = randomBytes(16).toString('hex');
      const expiresAt = new Date(now().getTime() + INVITE_DAYS * 86_400_000).toISOString();
      db.prepare(
        'INSERT INTO invites (token_hash, group_id, created_by, expires_at) VALUES (?, ?, ?, ?)',
      ).run(hashToken(token), groupId, userId, expiresAt);
      return { token, expiresAt };
    },

    /** The group an unexpired invite token opens, or undefined. */
    inviteGroup(token: string): GroupRow | undefined {
      if (!/^[0-9a-f]{32}$/.test(token)) return undefined;
      const row = db
        .prepare(
          'SELECT group_id AS groupId, expires_at AS expiresAt FROM invites WHERE token_hash = ?',
        )
        .get(hashToken(token)) as { groupId: number; expiresAt: string } | undefined;
      if (!row || row.expiresAt <= now().toISOString()) return undefined;
      return group(row.groupId);
    },

    /** Adds the user to the group; joining twice changes nothing. */
    join(groupId: number, userId: number): void {
      db.prepare(
        'INSERT OR IGNORE INTO members (group_id, user_id, joined_at) VALUES (?, ?, ?)',
      ).run(groupId, userId, now().toISOString());
    },
  };
}

export type GroupsRepo = ReturnType<typeof groupsRepo>;
