// Groups on the database (PA#3 rubric, criterion 1; task 2.1): a group with a
// total, an invite link, accept, the group view with members and caps, and
// the spending-cap route of docs/contract/spending-cap.md on real sessions.
// Another member's cap is refused with 403 not-your-cap (contract 1).
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';
import { makePlaceData } from './fixtures/placeData.js';

type App = ReturnType<typeof createApp>;

function setup() {
  const db = openDb();
  const app = createApp({ db, data: makePlaceData(), sessionSecret: 'test-secret' });
  return { db, app };
}

async function signUp(app: App, name: string) {
  const email = `${name.toLowerCase()}@example.com`;
  const res = await request(app)
    .post('/v1/auth/register')
    .send({ email, password: 'password-123', name });
  expect(res.status).toBe(201);
  return { id: res.body.user.id as number, auth: `Bearer ${res.body.token as string}`, email };
}

async function createGroup(app: App, auth: string, totalVnd = 4_000_000) {
  const res = await request(app)
    .post('/v1/groups')
    .set('Authorization', auth)
    .send({ name: 'Weekend in Saigon', totalVnd });
  expect(res.status).toBe(201);
  return res.body as { id: number; inviteUrl?: string };
}

async function invite(app: App, auth: string, groupId: number) {
  const res = await request(app).post(`/v1/groups/${groupId}/invites`).set('Authorization', auth);
  return res;
}

async function join(app: App, auth: string, token: string) {
  return request(app).post(`/v1/invites/${token}/accept`).set('Authorization', auth);
}

describe('POST /v1/groups', () => {
  it('creates a group with a total; the creator is its first member, with no cap', async () => {
    const { app } = setup();
    const an = await signUp(app, 'An');
    const res = await request(app)
      .post('/v1/groups')
      .set('Authorization', an.auth)
      .send({ name: 'Weekend in Saigon', totalVnd: 4_000_000 });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      id: expect.any(Number),
      name: 'Weekend in Saigon',
      totalVnd: 4_000_000,
      lowestCapVnd: null,
      members: [{ userId: an.id, name: 'An', capVnd: null, isMe: true }],
    });
  });

  it('refuses a total that is not a positive integer of VND', async () => {
    const { app } = setup();
    const an = await signUp(app, 'An');
    for (const totalVnd of [0, -5000, 1500.5, '4000000', 2_000_000_000]) {
      const res = await request(app)
        .post('/v1/groups')
        .set('Authorization', an.auth)
        .send({ name: 'G', totalVnd });
      expect(res.status, `totalVnd ${String(totalVnd)}`).toBe(400);
      expect(res.body.errors[0].pointer).toBe('/totalVnd');
    }
  });

  it('answers 401 with no session', async () => {
    const { app } = setup();
    const res = await request(app).post('/v1/groups').send({ name: 'G', totalVnd: 1_000_000 });
    expect(res.status).toBe(401);
  });
});

describe('invite by link', () => {
  it('a member creates a link; another user accepts it and becomes a member', async () => {
    const { app } = setup();
    const an = await signUp(app, 'An');
    const binh = await signUp(app, 'Binh');
    const group = await createGroup(app, an.auth);

    const inv = await invite(app, an.auth, group.id);
    expect(inv.status).toBe(201);
    expect(inv.body.token).toMatch(/^[0-9a-f]{32}$/);
    expect(inv.body.url).toBe(`/join/${inv.body.token as string}`);

    const preview = await request(app)
      .get(`/v1/invites/${inv.body.token as string}`)
      .set('Authorization', binh.auth);
    expect(preview.status).toBe(200);
    expect(preview.body).toMatchObject({ groupName: 'Weekend in Saigon', memberCount: 1 });

    const accepted = await join(app, binh.auth, inv.body.token as string);
    expect(accepted.status).toBe(200);
    expect(accepted.body.id).toBe(group.id);
    expect(accepted.body.members.map((m: { userId: number }) => m.userId)).toEqual([
      an.id,
      binh.id,
    ]);
  });

  it('accepting twice keeps one membership', async () => {
    const { app } = setup();
    const an = await signUp(app, 'An');
    const binh = await signUp(app, 'Binh');
    const group = await createGroup(app, an.auth);
    const token = (await invite(app, an.auth, group.id)).body.token as string;

    await join(app, binh.auth, token);
    const again = await join(app, binh.auth, token);
    expect(again.status).toBe(200);
    expect(again.body.members).toHaveLength(2);
  });

  it('an unknown token is 404 invite-not-found', async () => {
    const { app } = setup();
    const binh = await signUp(app, 'Binh');
    const res = await join(app, binh.auth, '0'.repeat(32));
    expect(res.status).toBe(404);
    expect(res.body.type).toMatch(/invite-not-found$/);
  });

  it('an outsider cannot create an invite: 404 group-not-found, as for an unknown group', async () => {
    const { app } = setup();
    const an = await signUp(app, 'An');
    const eve = await signUp(app, 'Eve');
    const group = await createGroup(app, an.auth);

    const outsider = await invite(app, eve.auth, group.id);
    const unknown = await invite(app, eve.auth, 999);
    expect(outsider.status).toBe(404);
    expect(outsider.body.type).toMatch(/group-not-found$/);
    expect(unknown.body).toEqual(outsider.body);
  });
});

describe('GET /v1/groups/:id and GET /v1/groups', () => {
  it('members see the members, their caps, the lowest cap and the total, but no emails', async () => {
    const { app } = setup();
    const an = await signUp(app, 'An');
    const binh = await signUp(app, 'Binh');
    const group = await createGroup(app, an.auth);
    await join(app, binh.auth, (await invite(app, an.auth, group.id)).body.token as string);
    await request(app)
      .put(`/v1/groups/${group.id}/members/${binh.id}/spending-cap`)
      .set('Authorization', binh.auth)
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ capVnd: 600_000 }));

    const res = await request(app).get(`/v1/groups/${group.id}`).set('Authorization', an.auth);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      totalVnd: 4_000_000,
      lowestCapVnd: 600_000,
      members: [
        { userId: an.id, name: 'An', capVnd: null, isMe: true },
        { userId: binh.id, name: 'Binh', capVnd: 600_000, isMe: false },
      ],
    });
    expect(JSON.stringify(res.body)).not.toContain('@example.com');
  });

  it('an outsider gets 404 group-not-found', async () => {
    const { app } = setup();
    const an = await signUp(app, 'An');
    const eve = await signUp(app, 'Eve');
    const group = await createGroup(app, an.auth);
    const res = await request(app).get(`/v1/groups/${group.id}`).set('Authorization', eve.auth);
    expect(res.status).toBe(404);
  });

  it('lists only my groups', async () => {
    const { app } = setup();
    const an = await signUp(app, 'An');
    const eve = await signUp(app, 'Eve');
    const mine = await createGroup(app, an.auth);
    await createGroup(app, eve.auth);
    const res = await request(app).get('/v1/groups').set('Authorization', an.auth);
    expect(res.status).toBe(200);
    expect(res.body.groups.map((g: { id: number }) => g.id)).toEqual([mine.id]);
  });
});

describe('the spending-cap route on the database, with real sessions', () => {
  async function twoMembers() {
    const ctx = setup();
    const an = await signUp(ctx.app, 'An');
    const binh = await signUp(ctx.app, 'Binh');
    const group = await createGroup(ctx.app, an.auth, 2_000_000);
    await join(ctx.app, binh.auth, (await invite(ctx.app, an.auth, group.id)).body.token as string);
    return { ...ctx, an, binh, group };
  }

  const putCap = (app: App, auth: string, groupId: number, userId: number, capVnd: unknown) =>
    request(app)
      .put(`/v1/groups/${groupId}/members/${userId}/spending-cap`)
      .set('Authorization', auth)
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ capVnd }));

  it('a member sets their own cap: 200 and it is stored', async () => {
    const { app, binh, group, db } = await twoMembers();
    const res = await putCap(app, binh.auth, group.id, binh.id, 500_000);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ groupId: group.id, userId: binh.id, capVnd: 500_000 });
    const row = db
      .prepare('SELECT cap_vnd FROM members WHERE group_id = ? AND user_id = ?')
      .get(group.id, binh.id) as { cap_vnd: number };
    expect(row.cap_vnd).toBe(500_000);
  });

  it("changing another member's cap is 403 not-your-cap, even for the group's creator", async () => {
    const { app, an, binh, group } = await twoMembers();
    const res = await putCap(app, an.auth, group.id, binh.id, 100_000);
    expect(res.status).toBe(403);
    expect(res.body.type).toMatch(/not-your-cap$/);
  });

  it('works with the session cookie as well as the Bearer token', async () => {
    const { app, group } = await twoMembers();
    const login = await request(app)
      .post('/v1/auth/login')
      .send({ email: 'binh@example.com', password: 'password-123' });
    const cookie = (login.headers['set-cookie'] as unknown as string[])[0]!.split(';')[0]!;
    const res = await request(app)
      .put(`/v1/groups/${group.id}/members/${login.body.user.id as number}/spending-cap`)
      .set('Cookie', cookie)
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ capVnd: 300_000 }));
    expect(res.status).toBe(200);
  });

  it('a cap above the group total is 422 cap-exceeds-group-total', async () => {
    const { app, binh, group } = await twoMembers();
    const res = await putCap(app, binh.auth, group.id, binh.id, 3_000_000);
    expect(res.status).toBe(422);
  });

  it('the PA#2 stub token (Bearer <userId>) is 401 on an app with a real database', async () => {
    const { app, binh, group } = await twoMembers();
    const res = await putCap(app, `Bearer ${binh.id}`, group.id, binh.id, 100_000);
    expect(res.status).toBe(401);
  });
});
