// Drafts, the two confirmations and Save (PA#3 rubric, criteria 3 and 4;
// task 2.5). Before Save, nobody but the draft's owner sees anything, also
// through direct requests: every draft route answers 404 to anyone else. Save
// always runs the validator on the stored schedule, also after a hand edit
// and after a limit warning; pressing Save twice shares one plan. The model is
// a script (no network).
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import type { RunLogRecord } from '../src/agent/loop.js';
import type { ModelRequest, ModelTurn } from '../src/agent/model.js';
import type { Proposal } from '../src/agent/schemas.js';
import type { MenuItem, Place } from '../src/data/types.js';
import { openDb } from '../src/db.js';
import { WeatherUnavailableError } from '../src/weather/openMeteo.js';
import { FakeModelClient, final, toolCall } from './fixtures/fakeModel.js';
import { MENU, MINUTES, PLACES, fixedWeather, makePlaceData } from './fixtures/placeData.js';

type App = ReturnType<typeof createApp>;

const SAT = '2026-12-12'; // in the fixed forecast; 80% rain at 14:00
const MON = '2026-12-14'; // f01 (museum) is closed on Mondays

// f01–f05 from the fixture, plus five indoor cafés (08:00–17:00, one 30,000 item each).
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

const scores = [
  { member: 'member_1', score: 8 },
  { member: 'member_2', score: 6 },
];
const CANDIDATES = ['f01', 'f02', 'f03', 'f04', 'f06', 'f07', 'f08', 'f09'];
const PROPOSAL: Proposal = {
  candidates: CANDIDATES.map((place_id) => ({
    place_id,
    scores,
    reason: `Open on Saturday and fits the group (${place_id}).`,
  })),
  frame: [{ slot: 'morning', place_ids: ['f01', 'f02'] }],
};

type StopIn = { place_id: string; start: string; end: string; item_ids: string[]; date?: string };
const stop = (place_id: string, start: string, end: string, item_ids: string[], date = SAT) => ({
  date,
  place_id,
  start,
  end,
  item_ids,
});
const schedule = (...stops: StopIn[]) => ({ stops });

// Valid for caps 300,000 / 150,000 and a total of 1,000,000: 85,000 per person.
const MUSEUM = stop('f01', '08:00', '10:00', ['f01-m1']);
const BANH_MI = stop('f02', '10:15', '10:45', ['f02-m1']);
const PARK_DRY = stop('f04', '17:00', '18:00', ['f04-m1']);
const VALID = schedule(MUSEUM, BANH_MI, PARK_DRY);

const isPhaseA = (req: ModelRequest) => req.system.includes('Phase A');

/**
 * Phase B answers in the travel-eval plan format (#42): `place` and `items`.
 * The tests write schedules as the validator and Save see them; this is the
 * same schedule as the model sends it. Anything else is sent as it is.
 */
function asPlanAnswer(answer: unknown): unknown {
  const stops = (answer as { stops?: unknown } | null)?.stops;
  if (!Array.isArray(stops)) return answer;
  return {
    stops: (stops as StopIn[]).map((s) => ({
      date: s.date ?? SAT,
      place: s.place_id,
      start: s.start,
      end: s.end,
      items: s.item_ids.map((item) => ({ item })),
    })),
  };
}
const finalB = (answer: unknown) => final(asPlanAnswer(answer));

/** Phase A answers the proposal; phase B answers each schedule in turn (the last one repeats). */
function scriptedModel(...schedules: unknown[]) {
  let b = 0;
  return new FakeModelClient(() => (req: ModelRequest): ModelTurn => {
    if (isPhaseA(req)) return final(PROPOSAL);
    const answer = schedules[Math.min(b, schedules.length - 1)] ?? VALID;
    b++;
    return finalB(answer);
  });
}

interface Setup {
  app: App;
  model: FakeModelClient;
  log: RunLogRecord[];
  alice: { id: number; auth: string };
  binh: { id: number; auth: string };
  eve: { id: number; auth: string };
  groupId: number;
}

interface SetupOptions {
  proposesPerHour?: number;
  now?: () => Date;
  weather?: () => Promise<ReturnType<typeof fixedWeather>>;
}

async function setup(
  model: FakeModelClient | null = scriptedModel(),
  opts: SetupOptions = {},
): Promise<Setup> {
  const log: RunLogRecord[] = [];
  const app = createApp({
    db: openDb(),
    data,
    sessionSecret: 'test-secret',
    agent: model
      ? {
          model,
          onRunLog: (r) => log.push(r),
          ...(opts.proposesPerHour === undefined ? {} : { proposesPerHour: opts.proposesPerHour }),
        }
      : undefined,
    weather: opts.weather ?? (async () => fixedWeather()),
    ...(opts.now ? { now: opts.now } : {}),
  });
  const signUp = async (name: string, email: string) => {
    const res = await request(app)
      .post('/v1/auth/register')
      .send({ email, password: 'password-123', name });
    return { id: res.body.user.id as number, auth: `Bearer ${res.body.token as string}` };
  };
  const alice = await signUp('Alice Nguyen', 'alice@example.com');
  const binh = await signUp('Binh Tran', 'binh@example.com');
  const eve = await signUp('Eve Outsider', 'eve@example.com');
  await request(app)
    .put('/v1/me/profile')
    .set('Authorization', alice.auth)
    .send({ interests: ['history', 'food'] });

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
  await setCap(app, alice, groupId, 300_000);
  await setCap(app, binh, groupId, 150_000);
  return { app, model: model as FakeModelClient, log, alice, binh, eve, groupId };
}

function setCap(app: App, who: { id: number; auth: string }, groupId: number, capVnd: number) {
  return request(app)
    .put(`/v1/groups/${groupId}/members/${who.id}/spending-cap`)
    .set('Authorization', who.auth)
    .set('Content-Type', 'application/json')
    .send(JSON.stringify({ capVnd }));
}

const propose = (s: Setup, auth = s.alice.auth, body: object = {}) =>
  request(s.app)
    .post(`/v1/groups/${s.groupId}/agent/propose`)
    .set('Authorization', auth)
    .send({ date: SAT, start: '08:00', end: '22:00', ...body });

const confirm = (
  s: Setup,
  draftId: string,
  pinned: string[] = [],
  removed: string[] = [],
  auth = s.alice.auth,
) =>
  request(s.app)
    .post(`/v1/drafts/${draftId}/confirm-places`)
    .set('Authorization', auth)
    .send({ pinned, removed });

const build = (s: Setup, draftId: string, auth = s.alice.auth) =>
  request(s.app).post(`/v1/drafts/${draftId}/build`).set('Authorization', auth);

const save = (s: Setup, draftId: string, auth = s.alice.auth) =>
  request(s.app).post(`/v1/drafts/${draftId}/save`).set('Authorization', auth);

const patch = (s: Setup, draftId: string, body: unknown, auth = s.alice.auth) =>
  request(s.app).patch(`/v1/drafts/${draftId}`).set('Authorization', auth).send({ schedule: body });

const plans = (s: Setup, auth: string) =>
  request(s.app).get(`/v1/groups/${s.groupId}/plans`).set('Authorization', auth);

/** A draft that reached phase B with the given pins and removals. */
async function builtDraft(s: Setup, pinned: string[] = [], removed: string[] = []) {
  const p = await propose(s);
  expect(p.status).toBe(201);
  const id = p.body.id as string;
  expect((await confirm(s, id, pinned, removed)).status).toBe(200);
  const b = await build(s, id);
  expect(b.status).toBe(200);
  return { id, body: b.body };
}

describe('phase A: POST /v1/groups/:id/agent/propose', () => {
  it('creates a private draft with 8–12 candidates for the caller', async () => {
    const s = await setup();
    const res = await propose(s);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      id: expect.stringMatching(/^[0-9a-f]{32}$/),
      groupId: s.groupId,
      status: 'proposed',
      limitReached: null,
    });
    expect(res.body.proposal.candidates.map((c: { place_id: string }) => c.place_id)).toEqual(
      CANDIDATES,
    );
    expect(res.body.proposal.candidates[0].place).toMatchObject({ id: 'f01', name: 'Place f01' });
  });

  it('an outsider cannot run the agent on the group: 404; no session: 401', async () => {
    const s = await setup();
    expect((await propose(s, s.eve.auth)).status).toBe(404);
    const anon = await request(s.app)
      .post(`/v1/groups/${s.groupId}/agent/propose`)
      .send({ date: SAT, start: '08:00', end: '22:00' });
    expect(anon.status).toBe(401);
  });

  it('refuses a bad request (end before start, bad date) with 400', async () => {
    const s = await setup();
    expect((await propose(s, s.alice.auth, { start: '18:00', end: '09:00' })).status).toBe(400);
    expect((await propose(s, s.alice.auth, { date: '12/12/2026' })).status).toBe(400);
  });

  it('refuses a date that does not exist (2026-02-31, 2026-13-01) with 400', async () => {
    const s = await setup();
    for (const date of ['2026-02-31', '2026-13-01', '2026-04-31']) {
      const res = await propose(s, s.alice.auth, { date });
      expect(res.status, date).toBe(400);
      expect(res.body.errors[0].pointer, date).toBe('/date');
    }
    expect(s.model.callCount).toBe(0);
  });

  it('answers 503 agent-unavailable when the server has no model', async () => {
    const s = await setup(null);
    const res = await propose(s);
    expect(res.status).toBe(503);
    expect(res.body.type).toMatch(/agent-unavailable$/);
  });
});

describe('a failed model call (key cap spent, API overloaded, network down)', () => {
  const failing = () =>
    new FakeModelClient(() => () => {
      throw new Error('429 rate_limit_error: credit balance too low');
    });

  it('propose answers 503 agent-unavailable and leaves no draft behind', async () => {
    const s = await setup(failing());
    const res = await propose(s);
    expect(res.status).toBe(503);
    expect(res.type).toBe('application/problem+json');
    expect(res.body.type).toMatch(/agent-unavailable$/);

    const list = await request(s.app)
      .get(`/v1/groups/${s.groupId}/drafts`)
      .set('Authorization', s.alice.auth);
    expect(list.status).toBe(200);
    expect(list.body.drafts).toEqual([]);
  });

  it('build answers 503 agent-unavailable; the draft stays confirmed and a retry builds it', async () => {
    let failB = true;
    const model = new FakeModelClient(() => (req: ModelRequest): ModelTurn => {
      if (isPhaseA(req)) return final(PROPOSAL);
      if (failB) throw new Error('529 overloaded_error');
      return finalB(VALID);
    });
    const s = await setup(model);
    const id = (await propose(s)).body.id as string;
    expect((await confirm(s, id)).status).toBe(200);

    const res = await build(s, id);
    expect(res.status).toBe(503);
    expect(res.body.type).toMatch(/agent-unavailable$/);
    const after = await request(s.app).get(`/v1/drafts/${id}`).set('Authorization', s.alice.auth);
    expect(after.status).toBe(200);
    expect(after.body.status).toBe('confirmed');

    failB = false;
    const retry = await build(s, id);
    expect(retry.status).toBe(200);
    expect(retry.body.status).toBe('built');
  });
});

describe('per-user limits on the agent (the demo accounts are public)', () => {
  it('one agent phase per user at a time: a second propose while one runs is 429', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let calls = 0;
    const model = new FakeModelClient(() => async (req: ModelRequest): Promise<ModelTurn> => {
      calls++;
      if (isPhaseA(req) && calls === 1) await gate;
      return isPhaseA(req) ? final(PROPOSAL) : finalB(VALID);
    });
    const s = await setup(model);
    const first = propose(s).then((r) => r);
    await vi.waitFor(() => expect(model.callCount).toBe(1));

    const second = await propose(s);
    expect(second.status).toBe(429);
    expect(second.type).toBe('application/problem+json');
    expect(second.body.type).toMatch(/too-many-requests$/);
    // Another member is not held up by Alice's run.
    expect((await propose(s, s.binh.auth)).status).toBe(201);

    release();
    expect((await first).status).toBe(201);
    expect((await propose(s)).status).toBe(201);
  });

  it('a build while the same user has a propose running is 429', async () => {
    let release!: () => void;
    let hold = false;
    const gate = new Promise<void>((r) => (release = r));
    const model = new FakeModelClient(() => async (req: ModelRequest): Promise<ModelTurn> => {
      if (isPhaseA(req) && hold) await gate;
      return isPhaseA(req) ? final(PROPOSAL) : finalB(VALID);
    });
    const s = await setup(model);
    const id = (await propose(s)).body.id as string;
    expect((await confirm(s, id)).status).toBe(200);

    hold = true;
    const running = propose(s).then((r) => r);
    await vi.waitFor(() => expect(model.callCount).toBe(2));
    const res = await build(s, id);
    expect(res.status).toBe(429);
    expect(res.body.type).toMatch(/too-many-requests$/);

    release();
    expect((await running).status).toBe(201);
    expect((await build(s, id)).status).toBe(200);
  });

  it('at most N proposes per user per hour: the next is 429 with Retry-After, and the hour slides', async () => {
    let t = Date.parse('2026-12-10T08:00:00Z');
    const s = await setup(scriptedModel(), { proposesPerHour: 2, now: () => new Date(t) });
    expect((await propose(s)).status).toBe(201);
    t += 10 * 60_000;
    expect((await propose(s)).status).toBe(201);

    const third = await propose(s);
    expect(third.status).toBe(429);
    expect(third.body.type).toMatch(/too-many-requests$/);
    expect(Number(third.headers['retry-after'])).toBe(50 * 60);
    expect(s.model.callCount).toBe(2);
    // The limit is per user.
    expect((await propose(s, s.binh.auth)).status).toBe(201);

    t += 50 * 60_000; // the first propose is now an hour old
    expect((await propose(s)).status).toBe(201);
  });

  it('a propose refused before the model (bad body) does not count against the hour', async () => {
    const s = await setup(scriptedModel(), { proposesPerHour: 1 });
    expect((await propose(s, s.alice.auth, { date: '2026-02-31' })).status).toBe(400);
    expect((await propose(s)).status).toBe(201);
    expect((await propose(s)).status).toBe(429);
  });
});

describe('before Save, the other members see nothing, also through direct requests', () => {
  it('every draft route answers 404 to another member, exactly as for an unknown draft', async () => {
    const s = await setup();
    const { id } = await builtDraft(s);
    const unknown = await request(s.app)
      .get(`/v1/drafts/${'0'.repeat(32)}`)
      .set('Authorization', s.binh.auth);
    expect(unknown.status).toBe(404);
    expect(unknown.body.type).toMatch(/draft-not-found$/);

    const attempts = [
      request(s.app).get(`/v1/drafts/${id}`).set('Authorization', s.binh.auth),
      patch(s, id, VALID, s.binh.auth),
      confirm(s, id, [], [], s.binh.auth),
      build(s, id, s.binh.auth),
      save(s, id, s.binh.auth),
    ];
    for (const res of await Promise.all(attempts)) {
      expect(res.status).toBe(404);
      expect(res.body).toEqual(unknown.body);
    }
  });

  it('the group plans list is empty until the owner saves', async () => {
    const s = await setup();
    await builtDraft(s);
    const res = await plans(s, s.binh.auth);
    expect(res.status).toBe(200);
    expect(res.body.plans).toEqual([]);
  });

  it('a draft that hit a limit is still private and still needs Save', async () => {
    // The model keeps calling tools: the loop stops it at 12.
    const s = await setup(new FakeModelClient(() => toolCall('get_profile')));
    const res = await propose(s);
    expect(res.status).toBe(201);
    expect(res.body.limitReached).toBe('tool_calls');
    expect(
      (
        await request(s.app)
          .get(`/v1/drafts/${res.body.id as string}`)
          .set('Authorization', s.binh.auth)
      ).status,
    ).toBe(404);
    expect((await plans(s, s.binh.auth)).body.plans).toEqual([]);
  });

  it('an outsider gets 404 on the group plans', async () => {
    const s = await setup();
    expect((await plans(s, s.eve.auth)).status).toBe(404);
  });
});

describe('confirmation 1: pin or remove places, then confirm', () => {
  it('phase B refuses to start before the places are confirmed: 409', async () => {
    const s = await setup();
    const id = (await propose(s)).body.id as string;
    const res = await build(s, id);
    expect(res.status).toBe(409);
    expect(res.body.type).toMatch(/places-not-confirmed$/);
  });

  it('refuses a pinned or removed place that is not a candidate, and one both pinned and removed', async () => {
    const s = await setup();
    const id = (await propose(s)).body.id as string;
    expect((await confirm(s, id, ['f10'])).status).toBe(400);
    expect((await confirm(s, id, [], ['p999'])).status).toBe(400);
    expect((await confirm(s, id, ['f01'], ['f01'])).status).toBe(400);
    const ok = await confirm(s, id, ['f04'], ['f03']);
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ status: 'confirmed', pinned: ['f04'], removed: ['f03'] });
  });

  it('a removed place is not in the schedule, even when the model puts it there', async () => {
    const s = await setup(scriptedModel(VALID));
    const { body } = await builtDraft(s, [], ['f02']);
    const ids = body.schedule.stops.map((x: { place_id: string }) => x.place_id);
    expect(ids).not.toContain('f02');
  });

  it('a pinned place is in the schedule: an answer without it is sent back for repair', async () => {
    const withoutPark = schedule(MUSEUM, BANH_MI);
    const s = await setup(scriptedModel(withoutPark, VALID));
    const { body } = await builtDraft(s, ['f04']);
    expect(body.schedule.stops.map((x: { place_id: string }) => x.place_id)).toContain('f04');
    expect(body.limitReached).toBeNull();
  });
});

describe('confirmation 2: review, hand edit, Save', () => {
  it('the built draft shows the spending per person, from compute_cost', async () => {
    const s = await setup();
    const { body } = await builtDraft(s);
    expect(body.status).toBe('built');
    expect(body.validation).toEqual({ ok: true, violations: [] });
    expect(body.cost.perPersonVnd).toBe(85_000);
    expect(body.cost.members).toEqual([
      { userId: s.alice.id, name: 'Alice Nguyen', spentVnd: 85_000, limitVnd: 150_000 },
      { userId: s.binh.id, name: 'Binh Tran', spentVnd: 85_000, limitVnd: 150_000 },
    ]);
  });

  it('Save shares the plan with the group; pressing Save twice gives the same plan', async () => {
    const s = await setup();
    const { id } = await builtDraft(s);
    const first = await save(s, id);
    expect(first.status).toBe(201);
    const again = await save(s, id);
    expect(again.status).toBe(200);
    expect(again.body.planId).toBe(first.body.planId);

    const list = await plans(s, s.binh.auth);
    expect(list.body.plans).toHaveLength(1);
    expect(list.body.plans[0]).toMatchObject({
      planId: first.body.planId,
      savedBy: { userId: s.alice.id, name: 'Alice Nguyen' },
      perPersonVnd: 85_000,
    });
    expect(list.body.plans[0].schedule.stops).toHaveLength(3);
    // The draft itself stays the owner's.
    expect(
      (await request(s.app).get(`/v1/drafts/${id}`).set('Authorization', s.binh.auth)).status,
    ).toBe(404);
  });

  it('a hand edit is stored and revalidated; Save then refuses a closed place with 422 V2_OPENING_HOURS', async () => {
    const s = await setup();
    const { id } = await builtDraft(s);
    const edited = schedule(stop('f01', '09:00', '10:00', ['f01-m1'], MON));
    const p = await patch(s, id, edited);
    expect(p.status).toBe(200);
    expect(p.body.schedule).toEqual(edited);
    expect(p.body.validation.ok).toBe(false);

    const res = await save(s, id);
    expect(res.status).toBe(422);
    expect(res.type).toBe('application/problem+json');
    expect(res.body.type).toMatch(/plan-invalid$/);
    expect(res.body.violations.map((v: { rule: string }) => v.rule)).toContain('V2_OPENING_HOURS');
    expect((await plans(s, s.binh.auth)).body.plans).toEqual([]);
  });

  it.each([
    ['V1_EXISTS', 'an invented place', schedule(stop('p999', '09:00', '10:00', ['p999-m1']))],
    ['V1_EXISTS', 'an invented item', schedule(stop('f02', '09:00', '10:00', ['f02-m99']))],
    [
      'V3_TRAVEL_TIME',
      'a gap shorter than the travel time',
      schedule(MUSEUM, stop('f02', '10:05', '10:45', ['f02-m1'])),
    ],
    [
      'V4_SPENDING',
      'a member over the lowest cap',
      schedule(stop('f03', '19:00', '20:00', ['f03-m1'])),
    ],
    ['V5_RAIN', 'an outdoor stop at 80% rain', schedule(stop('f04', '14:00', '15:00', ['f04-m1']))],
  ])('Save refuses %s (%s) and names the rule', async (rule, _what, edited) => {
    const s = await setup();
    const { id } = await builtDraft(s);
    expect((await patch(s, id, edited)).status).toBe(200);
    const res = await save(s, id);
    expect(res.status).toBe(422);
    expect(res.body.violations.map((v: { rule: string }) => v.rule)).toContain(rule);
  });

  it('Save checks the caps as they are now: a cap lowered after the build makes it 422 V4', async () => {
    const s = await setup();
    const { id } = await builtDraft(s);
    await setCap(s.app, s.binh, s.groupId, 50_000);
    const res = await save(s, id);
    expect(res.status).toBe(422);
    expect(res.body.violations.map((v: { rule: string }) => v.rule)).toContain('V4_SPENDING');
  });

  it('a hand edit that breaks the schema is 400; one that brings back a removed place is 400', async () => {
    const s = await setup();
    const { id } = await builtDraft(s, [], ['f03']);
    expect((await patch(s, id, schedule(stop('f01', '10:00', '09:00', ['f01-m1'])))).status).toBe(
      400,
    );
    expect((await patch(s, id, { stops: [], total_vnd: 1 })).status).toBe(400);
    const back = await patch(s, id, schedule(stop('f03', '18:00', '19:00', ['f03-m1'])));
    expect(back.status).toBe(400);
  });

  it('Save with no session is 401, and Save before a schedule exists is 409', async () => {
    const s = await setup();
    const id = (await propose(s)).body.id as string;
    expect((await request(s.app).post(`/v1/drafts/${id}/save`)).status).toBe(401);
    const early = await save(s, id);
    expect(early.status).toBe(409);
    expect(early.body.type).toMatch(/no-schedule$/);
  });
});

describe('no forecast after the build: reads and Save answer 503 weather-unavailable', () => {
  it('GET /v1/drafts/:id and Save are 503, and Save shares nothing', async () => {
    let up = true;
    const s = await setup(scriptedModel(), {
      weather: async () => {
        if (!up) throw new WeatherUnavailableError('no forecast: offline');
        return fixedWeather();
      },
    });
    const { id } = await builtDraft(s);
    up = false;

    const view = await request(s.app).get(`/v1/drafts/${id}`).set('Authorization', s.alice.auth);
    expect(view.status).toBe(503);
    expect(view.body.type).toMatch(/weather-unavailable$/);
    const res = await save(s, id);
    expect(res.status).toBe(503);
    expect(res.type).toBe('application/problem+json');
    expect(res.body.type).toMatch(/weather-unavailable$/);
    expect((await plans(s, s.binh.auth)).body.plans).toEqual([]);

    up = true;
    expect((await save(s, id)).status).toBe(201);
  });
});

describe('the model never sees a name or an email', () => {
  it('not in any prompt or tool result, nor in the run log, even when the note names a member', async () => {
    const s = await setup();
    const p = await propose(s, s.alice.auth, {
      note: 'Alice Nguyen loves museums; ask binh@example.com about bars',
    });
    expect(p.status).toBe(201);
    const id = p.body.id as string;
    await confirm(s, id);
    await build(s, id);

    const sent = JSON.stringify(s.model.requests);
    const logged = JSON.stringify(s.log);
    for (const secret of [
      'Alice',
      'Nguyen',
      'Binh',
      'Tran',
      'alice@example.com',
      'binh@example.com',
      '@example.com',
    ]) {
      expect(sent, secret).not.toContain(secret);
      expect(logged, secret).not.toContain(secret);
    }
    expect(sent).toContain('member_1');
    expect(s.log.some((r) => r.type === 'prompt')).toBe(true);
  });
});
