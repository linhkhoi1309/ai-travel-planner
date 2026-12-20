// Editing the group total (brief section 4, part 4; PA#5 criterion 2): only
// the member who created the group may change it; it may not drop below a
// member's cap (contract 4.1, cap-exceeds-group-total, seen from the other
// side); a saved plan that no longer fits becomes needs-revalidation.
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
  const res = await request(app)
    .post('/v1/auth/register')
    .send({ email: `${name.toLowerCase()}@example.com`, password: 'password-123', name });
  return { id: res.body.user.id as number, auth: `Bearer ${res.body.token as string}` };
}

async function groupOfTwo(app: App) {
  const an = await signUp(app, 'An');
  const binh = await signUp(app, 'Binh');
  const g = await request(app)
    .post('/v1/groups')
    .set('Authorization', an.auth)
    .send({ name: 'Trip', totalVnd: 2_000_000 });
  const inv = await request(app)
    .post(`/v1/groups/${g.body.id}/invites`)
    .set('Authorization', an.auth);
  await request(app).post(`/v1/invites/${inv.body.token}/accept`).set('Authorization', binh.auth);
  return { an, binh, groupId: g.body.id as number };
}

const patch = (app: App, auth: string, groupId: number, body: unknown) =>
  request(app)
    .patch(`/v1/groups/${groupId}`)
    .set('Authorization', auth)
    .send(body as object);

describe('PATCH /v1/groups/:groupId', () => {
  it('lets the creator change the total, and the group view shows who may', async () => {
    const { app } = setup();
    const { an, binh, groupId } = await groupOfTwo(app);
    const res = await patch(app, an.auth, groupId, { totalVnd: 3_000_000 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ totalVnd: 3_000_000, canEditTotal: true, affectedPlans: [] });
    const asBinh = await request(app).get(`/v1/groups/${groupId}`).set('Authorization', binh.auth);
    expect(asBinh.body).toMatchObject({ totalVnd: 3_000_000, canEditTotal: false });
  });

  it('refuses another member with 403 not-group-owner, and a stranger with 404', async () => {
    const { app } = setup();
    const { binh, groupId } = await groupOfTwo(app);
    const res = await patch(app, binh.auth, groupId, { totalVnd: 1 });
    expect(res.status).toBe(403);
    expect(res.body.type).toMatch(/not-group-owner$/);
    const stranger = await signUp(app, 'Chi');
    expect((await patch(app, stranger.auth, groupId, { totalVnd: 1 })).status).toBe(404);
  });

  it('validates the total as a positive integer number of VND', async () => {
    const { app } = setup();
    const { an, groupId } = await groupOfTwo(app);
    for (const totalVnd of [0, -5, 1.5, '1000', 2_000_000_000]) {
      const res = await patch(app, an.auth, groupId, { totalVnd });
      expect(res.status).toBe(400);
      expect(res.body.errors[0].pointer).toBe('/totalVnd');
    }
  });

  it("refuses a total below a member's cap with 422 total-below-cap", async () => {
    const { app } = setup();
    const { binh, an, groupId } = await groupOfTwo(app);
    const cap = await request(app)
      .put(`/v1/groups/${groupId}/members/${binh.id}/spending-cap`)
      .set('Authorization', binh.auth)
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ capVnd: 900_000 }));
    expect(cap.status).toBe(200);
    const res = await patch(app, an.auth, groupId, { totalVnd: 800_000 });
    expect(res.status).toBe(422);
    expect(res.body.type).toMatch(/total-below-cap$/);
    const g = await request(app).get(`/v1/groups/${groupId}`).set('Authorization', an.auth);
    expect(g.body.totalVnd).toBe(2_000_000);
  });

  it('marks a saved plan whose cost is now over the total as needs-revalidation', async () => {
    const { app, db } = setup();
    const { an, binh, groupId } = await groupOfTwo(app);
    db.prepare(
      "INSERT INTO plans (id, group_id, status, cost_per_member) VALUES (77, ?, 'saved', ?)",
    ).run(groupId, JSON.stringify({ [an.id]: 600_000, [binh.id]: 600_000 }));
    db.prepare(
      "INSERT INTO plans (id, group_id, status, cost_per_member) VALUES (78, ?, 'saved', ?)",
    ).run(groupId, JSON.stringify({ [an.id]: 100_000, [binh.id]: 100_000 }));
    const res = await patch(app, an.auth, groupId, { totalVnd: 1_000_000 });
    expect(res.status).toBe(200);
    expect(res.body.affectedPlans).toEqual([{ planId: 77, status: 'needs-revalidation' }]);
    const row = db.prepare('SELECT status FROM plans WHERE id = 78').get() as { status: string };
    expect(row.status).toBe('saved');
  });
});
