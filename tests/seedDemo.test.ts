// The four test accounts of PA3.md, in one group with different, low caps
// (task 3.4). Seeded at boot when DEMO_PASSWORD is set; running it again
// changes nothing, so a restart keeps whatever the testers did.
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';
import { DEMO_ACCOUNTS, DEMO_GROUP, seedDemo } from '../src/seedDemo.js';
import { makePlaceData } from './fixtures/placeData.js';

const PASSWORD = 'demo-password-for-tests';

describe('seedDemo', () => {
  it('creates four members of one group, each with their own cap, and they can sign in', async () => {
    const db = openDb();
    seedDemo(db, PASSWORD, () => new Date('2026-12-09T00:00:00Z'));
    const app = createApp({ db, data: makePlaceData(), sessionSecret: 'test-secret' });

    expect(DEMO_ACCOUNTS).toHaveLength(4);
    const caps = new Set(DEMO_ACCOUNTS.map((a) => a.capVnd));
    expect(caps.size).toBe(4);

    const login = await request(app)
      .post('/v1/auth/login')
      .send({ email: DEMO_ACCOUNTS[0]!.email, password: PASSWORD });
    expect(login.status).toBe(200);
    const groups = await request(app)
      .get('/v1/groups')
      .set('Authorization', `Bearer ${login.body.token as string}`);
    expect(groups.body.groups).toHaveLength(1);
    const group = await request(app)
      .get(`/v1/groups/${groups.body.groups[0].id as number}`)
      .set('Authorization', `Bearer ${login.body.token as string}`);
    expect(group.body).toMatchObject({ name: DEMO_GROUP.name, totalVnd: DEMO_GROUP.totalVnd });
    expect(group.body.members.map((m: { capVnd: number }) => m.capVnd)).toEqual(
      DEMO_ACCOUNTS.map((a) => a.capVnd),
    );
  });

  it('running it again changes nothing, not even a cap a tester changed', () => {
    const db = openDb();
    seedDemo(db, PASSWORD);
    db.prepare('UPDATE members SET cap_vnd = 1000').run();
    seedDemo(db, PASSWORD);
    const count = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
    expect(count('SELECT COUNT(*) AS n FROM users')).toBe(4);
    expect(count('SELECT COUNT(*) AS n FROM groups')).toBe(1);
    expect(count('SELECT COUNT(*) AS n FROM members WHERE cap_vnd = 1000')).toBe(4);
  });
});
