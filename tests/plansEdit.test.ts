// Editing together (brief section 4, part 7; PA#5 task 3.1). Members edit a
// saved plan with PATCH /v1/plans/:id and If-Match: <version>. A stale
// version answers 409 with the plan as it is now, so nobody overwrites a
// change they have not seen; every edit runs the validator again (plan trap 8:
// editing a saved plan must not reopen the hole PA#4 closed).
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { openDb, type Db } from '../src/db.js';
import { createLogger } from '../src/obs/log.js';
import { MENU, MINUTES, PLACES, fixedWeather, makePlaceData } from './fixtures/placeData.js';

type App = ReturnType<typeof createApp>;

const SAT = '2026-12-12';
const data = makePlaceData(PLACES, MENU, MINUTES);
const stop = (place_id: string, start: string, end: string, item_ids: string[]) => ({
  date: SAT,
  place_id,
  start,
  end,
  item_ids,
});
// Valid for caps 300,000 / 150,000 (tests/drafts.test.ts, VALID).
const MUSEUM = stop('f01', '08:00', '10:00', ['f01-m1']);
const BANH_MI = stop('f02', '10:15', '10:45', ['f02-m1']);
const PARK_DRY = stop('f04', '17:00', '18:00', ['f04-m1']);
const VALID = { stops: [MUSEUM, BANH_MI, PARK_DRY] };
// Two different valid edits of it.
const ALICE_EDIT = { stops: [MUSEUM, BANH_MI] };
const BINH_EDIT = { stops: [MUSEUM, PARK_DRY] };
// The park at 14:00 in 80% rain (V5).
const RAINY = { stops: [MUSEUM, stop('f04', '14:00', '15:00', ['f04-m1'])] };

interface Setup {
  app: App;
  db: Db;
  alice: string;
  binh: string;
  eve: string;
  groupId: number;
  planId: number;
}

async function setup(): Promise<Setup> {
  const db = openDb();
  const app = createApp({
    db,
    data,
    sessionSecret: 'test-secret',
    log: createLogger({ db }),
    weather: async () => fixedWeather(),
  });
  const signUp = async (name: string, email: string) => {
    const res = await request(app)
      .post('/v1/auth/register')
      .send({ email, password: 'password-123', name });
    return { auth: `Bearer ${res.body.token as string}`, id: res.body.user.id as number };
  };
  const alice = await signUp('Alice Nguyen', 'alice@example.com');
  const binh = await signUp('Binh Tran', 'binh@example.com');
  const eve = await signUp('Eve Outsider', 'eve@example.com');
  const group = await request(app)
    .post('/v1/groups')
    .set('Authorization', alice.auth)
    .send({ name: 'Saturday', totalVnd: 1_000_000 });
  const groupId = group.body.id as number;
  const inv = await request(app)
    .post(`/v1/groups/${groupId}/invites`)
    .set('Authorization', alice.auth);
  await request(app)
    .post(`/v1/invites/${inv.body.token as string}/accept`)
    .set('Authorization', binh.auth);
  for (const [who, capVnd] of [
    [alice, 300_000],
    [binh, 150_000],
  ] as const) {
    await request(app)
      .put(`/v1/groups/${groupId}/members/${who.id}/spending-cap`)
      .set('Authorization', who.auth)
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ capVnd }));
  }
  // A saved plan, built by hand (no model).
  const draft = await request(app)
    .post(`/v1/groups/${groupId}/manual`)
    .set('Authorization', alice.auth)
    .send({ date: SAT, start: '08:00', end: '22:00' });
  const id = draft.body.id as string;
  await request(app)
    .patch(`/v1/drafts/${id}`)
    .set('Authorization', alice.auth)
    .send({ schedule: VALID });
  const saved = await request(app).post(`/v1/drafts/${id}/save`).set('Authorization', alice.auth);
  expect(saved.status).toBe(201);
  return {
    app,
    db,
    alice: alice.auth,
    binh: binh.auth,
    eve: eve.auth,
    groupId,
    planId: saved.body.planId as number,
  };
}

const get = (s: Setup, auth: string) =>
  request(s.app).get(`/v1/plans/${s.planId}`).set('Authorization', auth);

const edit = (s: Setup, auth: string, version: number | null, schedule: unknown) => {
  const req = request(s.app).patch(`/v1/plans/${s.planId}`).set('Authorization', auth);
  if (version !== null) req.set('If-Match', `"${version}"`);
  return req.send({ schedule });
};

const placesOf = (body: { schedule: { stops: { place_id: string }[] } }) =>
  body.schedule.stops.map((x) => x.place_id);

describe('editing a saved plan together', () => {
  it('a member reads the plan with its version (also as an ETag); an outsider gets 404', async () => {
    const s = await setup();
    const res = await get(s, s.binh);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ planId: s.planId, groupId: s.groupId, version: 1 });
    expect(placesOf(res.body)).toEqual(['f01', 'f02', 'f04']);
    expect(res.headers.etag).toBe('"1"');
    expect((await get(s, s.eve)).status).toBe(404);
    expect((await edit(s, s.eve, 1, ALICE_EDIT)).status).toBe(404);
  });

  it('an edit without If-Match is refused with 428', async () => {
    const s = await setup();
    const res = await edit(s, s.alice, null, ALICE_EDIT);
    expect(res.status).toBe(428);
    expect(res.body.type).toMatch(/precondition-required$/);
  });

  it('an edit on the current version is saved, bumps the version, and every member sees it', async () => {
    const s = await setup();
    const res = await edit(s, s.binh, 1, BINH_EDIT);
    expect(res.status).toBe(200);
    expect(res.body.version).toBe(2);
    expect(res.headers.etag).toBe('"2"');
    expect(placesOf((await get(s, s.alice)).body)).toEqual(['f01', 'f04']);
    const list = await request(s.app)
      .get(`/v1/groups/${s.groupId}/plans`)
      .set('Authorization', s.alice);
    expect(list.body.plans[0]).toMatchObject({ planId: s.planId, version: 2 });
  });

  it('a stale version answers 409 with the plan as it is now, and changes nothing', async () => {
    const s = await setup();
    await edit(s, s.alice, 1, ALICE_EDIT);
    const stale = await edit(s, s.binh, 1, BINH_EDIT);
    expect(stale.status).toBe(409);
    expect(stale.body.type).toMatch(/plan-conflict$/);
    expect(stale.body.current).toMatchObject({ version: 2 });
    expect(placesOf(stale.body.current)).toEqual(['f01', 'f02']);
    expect(placesOf((await get(s, s.alice)).body)).toEqual(['f01', 'f02']);
  });

  it('two writers race on one version: one wins, the other gets 409 with the winner, then re-applies; no change is lost silently', async () => {
    const s = await setup();
    const [a, b] = await Promise.all([
      edit(s, s.alice, 1, ALICE_EDIT),
      edit(s, s.binh, 1, BINH_EDIT),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const [winner, loser] = a.status === 200 ? [a, b] : [b, a];
    const loserAuth = a.status === 200 ? s.binh : s.alice;
    const loserEdit = a.status === 200 ? BINH_EDIT : ALICE_EDIT;
    // The loser is shown exactly what the winner saved.
    expect(loser.body.current).toMatchObject({ version: 2 });
    expect(placesOf(loser.body.current)).toEqual(placesOf(winner.body));

    const again = await edit(s, loserAuth, 2, loserEdit);
    expect(again.status).toBe(200);
    expect(again.body.version).toBe(3);
    expect(placesOf((await get(s, s.alice)).body)).toEqual(loserEdit.stops.map((x) => x.place_id));
  });

  it('every edit runs the validator: a rule-breaking edit is refused with its violations and the plan stays', async () => {
    const s = await setup();
    const res = await edit(s, s.binh, 1, RAINY);
    expect(res.status).toBe(422);
    expect(res.body.type).toMatch(/plan-invalid$/);
    expect(res.body.violations.map((v: { rule: string }) => v.rule)).toContain('V5_RAIN');
    const now = await get(s, s.alice);
    expect(now.body.version).toBe(1);
    expect(placesOf(now.body)).toEqual(['f01', 'f02', 'f04']);
  });

  it('logs each saved edit with the plan, the version and the person', async () => {
    const s = await setup();
    await edit(s, s.binh, 1, BINH_EDIT);
    await edit(s, s.alice, 1, ALICE_EDIT);
    const rows = s.db
      .prepare("SELECT event, fields FROM logs WHERE event LIKE 'plan.%' AND fields LIKE ?")
      .all(`%"planId":${s.planId}%`) as { event: string; fields: string }[];
    const events = rows.map((r) => ({ event: r.event, ...JSON.parse(r.fields) }));
    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ event: 'plan.edit', mode: 'saved', version: 2 }),
        expect.objectContaining({
          event: 'plan.conflict',
          planId: s.planId,
          version: 1,
          current: 2,
        }),
      ]),
    );
  });
});

// Bao's review of #66, point 3 (follow-up): a lower cap sets the plan to
// needs-revalidation without a new version, so the GET must not be cached or
// answered 304 on the version's ETag.
describe('review on #66', () => {
  it('3. the plan is never served from cache: no-store, and no 304 on the old ETag', async () => {
    const s = await setup();
    const me = await request(s.app).get('/v1/me').set('Authorization', s.binh);
    await request(s.app)
      .put(`/v1/groups/${s.groupId}/members/${me.body.user.id as number}/spending-cap`)
      .set('Authorization', s.binh)
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ capVnd: 10_000 }));
    const res = await get(s, s.alice).set('If-None-Match', '"1"');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toMatch(/no-store/);
    expect(res.body).toMatchObject({ version: 1, status: 'needs-revalidation' });
  });
});
