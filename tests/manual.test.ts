// Manual mode (brief section 4, part 6; PA#5 criterion 4). A person builds the
// schedule by hand: a manual draft has no model call, is private to its owner
// like an agent draft, and goes through the same PATCH and the same Save, so
// the same validator decides (plan trap 8). Both modes log plan.opened,
// plan.edit, plan.validate and plan.saved with the draft's run id, so the time
// from opened to saved can be compared per mode from the logs.
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import type { ModelRequest, ModelTurn } from '../src/agent/model.js';
import type { Proposal } from '../src/agent/schemas.js';
import type { MenuItem, Place } from '../src/data/types.js';
import { openDb, type Db } from '../src/db.js';
import { createLogger } from '../src/obs/log.js';
import { seedRoles } from '../src/seedDemo.js';
import { FakeModelClient, final } from './fixtures/fakeModel.js';
import { MENU, MINUTES, PLACES, fixedWeather, makePlaceData } from './fixtures/placeData.js';

type App = ReturnType<typeof createApp>;

const SAT = '2026-12-12';
const EXTRA: Place[] = ['f06', 'f07', 'f08', 'f09', 'f10'].map((id) => ({
  ...PLACES[4]!,
  id,
  name: `Place ${id}`,
}));
const EXTRA_MENU: MenuItem[] = EXTRA.map((p) => ({
  item_id: `${p.id}-m1`,
  place_id: p.id,
  name: 'Trà đá',
  kind: 'drink',
  price_vnd: 30_000,
}));
const data = makePlaceData([...PLACES, ...EXTRA], [...MENU, ...EXTRA_MENU], MINUTES);

const stop = (place_id: string, start: string, end: string, item_ids: string[]) => ({
  date: SAT,
  place_id,
  start,
  end,
  item_ids,
});
// Valid for caps 300,000 / 150,000 (tests/drafts.test.ts, VALID).
const VALID = {
  stops: [
    stop('f01', '08:00', '10:00', ['f01-m1']),
    stop('f02', '10:15', '10:45', ['f02-m1']),
    stop('f04', '17:00', '18:00', ['f04-m1']),
  ],
};
// The park at 14:00 in 80% rain (V5) and the museum before it opens (V2).
const INVALID = {
  stops: [stop('f01', '06:00', '07:00', ['f01-m1']), stop('f04', '14:00', '15:00', ['f04-m1'])],
};

const PROPOSAL: Proposal = {
  candidates: ['f01', 'f02', 'f03', 'f04', 'f06', 'f07', 'f08', 'f09'].map((place_id) => ({
    place_id,
    scores: [
      { member: 'member_1', score: 8 },
      { member: 'member_2', score: 6 },
    ],
    reason: 'Open on Saturday.',
  })),
  frame: [{ slot: 'morning', place_ids: ['f01', 'f02'] }],
};

interface Setup {
  app: App;
  db: Db;
  model: FakeModelClient;
  alice: string;
  aliceId: number;
  eve: string;
  observer: string;
  groupId: number;
}

async function setup(
  withAgent = true,
  opts: { model?: FakeModelClient; weather?: () => Promise<ReturnType<typeof fixedWeather>> } = {},
): Promise<Setup> {
  const db = openDb();
  seedRoles(db, 'marking-password');
  const model =
    opts.model ??
    new FakeModelClient(
      () =>
        (req: ModelRequest): ModelTurn =>
          req.system.includes('Phase A') ? final(PROPOSAL) : final({ stops: [] }),
    );
  const app = createApp({
    db,
    data,
    sessionSecret: 'test-secret',
    log: createLogger({ db }),
    agent: withAgent ? { model } : undefined,
    weather: opts.weather ?? (async () => fixedWeather()),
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
  const obs = await request(app)
    .post('/v1/auth/login')
    .send({ email: 'observer@atp-demo.test', password: 'marking-password' });
  return {
    app,
    db,
    model,
    alice: alice.auth,
    aliceId: alice.id,
    eve: eve.auth,
    observer: `Bearer ${obs.body.token as string}`,
    groupId,
  };
}

const openManual = (s: Setup, auth = s.alice, body: object = {}) =>
  request(s.app)
    .post(`/v1/groups/${s.groupId}/manual`)
    .set('Authorization', auth)
    .send({ date: SAT, start: '08:00', end: '22:00', ...body });

const patch = (s: Setup, id: string, schedule: unknown) =>
  request(s.app).patch(`/v1/drafts/${id}`).set('Authorization', s.alice).send({ schedule });

const save = (s: Setup, id: string) =>
  request(s.app).post(`/v1/drafts/${id}/save`).set('Authorization', s.alice);

/** The fields of each log line with this event and run id, oldest first. */
const events = (db: Db, event: string, runId: string) =>
  (
    db
      .prepare('SELECT fields FROM logs WHERE event = ? AND run_id = ? ORDER BY id')
      .all(event, runId) as { fields: string }[]
  ).map((r) => JSON.parse(r.fields) as Record<string, unknown>);

describe('manual mode', () => {
  it('opens a private manual draft with no model call, also when the agent is off', async () => {
    for (const withAgent of [true, false]) {
      const s = await setup(withAgent);
      const res = await openManual(s);
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        mode: 'manual',
        groupId: s.groupId,
        status: 'confirmed',
        proposal: null,
        schedule: null,
        request: { date: SAT, start: '08:00', end: '22:00' },
      });
      expect(s.model.callCount).toBe(0);
      const other = await request(s.app)
        .get(`/v1/drafts/${res.body.id as string}`)
        .set('Authorization', s.eve);
      expect(other.status).toBe(404);
    }
  });

  it('refuses a group the caller is not in, and a bad request', async () => {
    const s = await setup();
    expect((await openManual(s, s.eve)).status).toBe(404);
    const bad = await openManual(s, s.alice, { start: '20:00', end: '08:00' });
    expect(bad.status).toBe(400);
  });

  it('saves through the same validator: a broken schedule is refused, a valid one is shared', async () => {
    const s = await setup();
    const id = (await openManual(s)).body.id as string;
    expect((await save(s, id)).body.type).toMatch(/no-schedule$/);

    const checked = await patch(s, id, INVALID);
    expect(checked.status).toBe(200);
    expect(checked.body.validation.ok).toBe(false);
    const refused = await save(s, id);
    expect(refused.status).toBe(422);
    expect(refused.body.violations.map((v: { rule: string }) => v.rule)).toEqual(
      expect.arrayContaining(['V2_OPENING_HOURS', 'V5_RAIN']),
    );

    expect((await patch(s, id, VALID)).body.validation.ok).toBe(true);
    const saved = await save(s, id);
    expect(saved.status).toBe(201);
    const plans = await request(s.app)
      .get(`/v1/groups/${s.groupId}/plans`)
      .set('Authorization', s.alice);
    expect(plans.body.plans).toHaveLength(1);
    expect(plans.body.plans[0]).toMatchObject({ planId: saved.body.planId, mode: 'manual' });
  });

  it('a manual draft cannot be sent to the agent', async () => {
    const s = await setup();
    const id = (await openManual(s)).body.id as string;
    for (const path of ['build', 'confirm-places']) {
      const res = await request(s.app)
        .post(`/v1/drafts/${id}/${path}`)
        .set('Authorization', s.alice)
        .send({ pinned: [], removed: [] });
      expect(res.status).toBe(409);
      expect(res.body.type).toMatch(/manual-draft$/);
    }
    expect(s.model.callCount).toBe(0);
  });
});

describe('plan events, both modes (criterion 4)', () => {
  it('manual: opened, each edit and check, a blocked save, then saved with edits, blocks and seconds', async () => {
    const s = await setup();
    const id = (await openManual(s)).body.id as string;
    const runId = `run_${id}`;
    await patch(s, id, INVALID);
    await save(s, id);
    await patch(s, id, VALID);
    await save(s, id);

    expect(events(s.db, 'plan.opened', runId)).toEqual([
      expect.objectContaining({
        mode: 'manual',
        draftId: id,
        groupId: s.groupId,
        person: s.aliceId,
      }),
    ]);
    expect(events(s.db, 'plan.edit', runId).map((e) => e.edits)).toEqual([1, 2]);
    expect(events(s.db, 'plan.validate', runId).map((e) => e.violations)).toEqual([
      expect.any(Number),
      0,
    ]);
    expect(events(s.db, 'plan.validate', runId)[0]!.violations).toBeGreaterThan(0);
    const [saved] = events(s.db, 'plan.saved', runId);
    expect(saved).toMatchObject({
      mode: 'manual',
      edits: 2,
      violationsBlocked: 1,
      person: s.aliceId,
    });
    expect(saved!.seconds).toEqual(expect.any(Number));
  });

  it('agent: opened when the plan is started, before the model answers', async () => {
    const s = await setup();
    const p = await request(s.app)
      .post(`/v1/groups/${s.groupId}/agent/propose`)
      .set('Authorization', s.alice)
      .send({ date: SAT, start: '08:00', end: '22:00' });
    expect(p.status).toBe(201);
    expect(p.body.mode).toBe('agent');
    const runId = `run_${p.body.id as string}`;
    expect(events(s.db, 'plan.opened', runId)).toEqual([
      expect.objectContaining({ mode: 'agent', person: s.aliceId }),
    ]);
  });

  it('/v1/ops/plan-sessions lists each plan with mode, seconds, edits and saves blocked, by user id only', async () => {
    const s = await setup();
    const id = (await openManual(s)).body.id as string;
    await patch(s, id, INVALID);
    await save(s, id);
    await patch(s, id, VALID);
    await save(s, id);
    const res = await request(s.app).get('/v1/ops/plan-sessions').set('Authorization', s.observer);
    expect(res.status).toBe(200);
    expect(res.body.sessions).toEqual([
      expect.objectContaining({
        runId: `run_${id}`,
        mode: 'manual',
        userId: s.aliceId,
        groupId: s.groupId,
        edits: 2,
        violationsBlocked: 1,
        saved: true,
        seconds: expect.any(Number),
      }),
    ]);
    expect(JSON.stringify(res.body)).not.toMatch(/Alice|alice@/);
    expect(
      (await request(s.app).get('/v1/ops/plan-sessions').set('Authorization', s.alice)).status,
    ).toBe(403);
  });
});

// Bao's review of #65 (at beab720). Points 1 and 6 are in the screen
// (web/src/pages/Draft.tsx) and have no test here.
describe('review on #65', () => {
  const count = (db: Db, sql: string) => (db.prepare(sql).get() as { n: number }).n;

  it('2. with the forecast down, opening a manual plan leaves no draft and no plan.opened', async () => {
    const s = await setup(true, {
      weather: () => Promise.reject(new Error('Open-Meteo is down')),
    });
    const res = await openManual(s);
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(count(s.db, 'SELECT COUNT(*) AS n FROM drafts')).toBe(0);
    expect(count(s.db, "SELECT COUNT(*) AS n FROM logs WHERE event = 'plan.opened'")).toBe(0);
  });

  it('3. an agent attempt that failed is still a session, marked failed', async () => {
    const s = await setup(true, {
      model: new FakeModelClient(() => () => Promise.reject(new Error('overloaded'))),
    });
    const p = await request(s.app)
      .post(`/v1/groups/${s.groupId}/agent/propose`)
      .set('Authorization', s.alice)
      .send({ date: SAT, start: '08:00', end: '22:00' });
    expect(p.status).toBe(503);
    const res = await request(s.app).get('/v1/ops/plan-sessions').set('Authorization', s.observer);
    expect(res.body.sessions).toEqual([
      expect.objectContaining({
        mode: 'agent',
        userId: s.aliceId,
        groupId: s.groupId,
        saved: false,
        failed: true,
      }),
    ]);
  });

  it('4. edits stop counting once the plan is saved', async () => {
    const s = await setup();
    const id = (await openManual(s)).body.id as string;
    await patch(s, id, VALID);
    expect((await save(s, id)).status).toBe(201);
    await patch(s, id, VALID);
    await patch(s, id, VALID);
    const res = await request(s.app).get('/v1/ops/plan-sessions').set('Authorization', s.observer);
    expect(res.body.sessions).toEqual([expect.objectContaining({ edits: 1, saved: true })]);
  });

  it('5. a manual plan is not listed among agent runs', async () => {
    const s = await setup();
    const id = (await openManual(s)).body.id as string;
    await patch(s, id, VALID);
    expect((await save(s, id)).status).toBe(201);
    const runs = await request(s.app).get('/v1/ops/runs').set('Authorization', s.observer);
    expect(runs.body.runs.map((r: { runId: string }) => r.runId)).not.toContain(`run_${id}`);
  });
});
