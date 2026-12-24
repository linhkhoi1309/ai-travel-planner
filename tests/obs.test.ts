// Observability (PA#5 criterion 3; plan tasks 1.2 and 2.1). One JSON log line
// per event, to stdout and the `logs` table, carrying the request id of the
// HTTP request and the run id of the agent run. Spans come from the loop's own
// run log (the counter that writes tool-log.jsonl), never from a second count.
// Metrics and the SLO are SQL over spans; the alert fires and resolves once per
// change, with a fake clock. No name, email, password or key in any log line
// (trap 2: criterion 3 is capped at 4 otherwise).
import { request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import type { ModelRequest, ModelTurn } from '../src/agent/model.js';
import type { Proposal } from '../src/agent/schemas.js';
import type { MenuItem, Place } from '../src/data/types.js';
import { openDb, type Db } from '../src/db.js';
import { createAlerter, discordNotifier, type AlertChange } from '../src/obs/alerts.js';
import { requestContext } from '../src/obs/http.js';
import { planOutcomes, sloStatus } from '../src/obs/metrics.js';
import { pruneObs } from '../src/obs/retention.js';
import { setRunId, withContext } from '../src/obs/context.js';
import { createLogger } from '../src/obs/log.js';
import { recordSpan, spansFromRunLog } from '../src/obs/trace.js';
import { seedRoles } from '../src/seedDemo.js';
import { FakeModelClient, final, toolCall } from './fixtures/fakeModel.js';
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

const scores = [
  { member: 'member_1', score: 8 },
  { member: 'member_2', score: 6 },
];
const PROPOSAL: Proposal = {
  candidates: ['f01', 'f02', 'f03', 'f04', 'f06', 'f07', 'f08', 'f09'].map((place_id) => ({
    place_id,
    scores,
    reason: `Open on Saturday (${place_id}).`,
  })),
  frame: [{ slot: 'morning', place_ids: ['f01', 'f02'] }],
};
// Valid for caps 300,000 / 150,000 (tests/drafts.test.ts, VALID), in the plan format.
const ANSWER = {
  stops: [
    { date: SAT, place: 'f01', start: '08:00', end: '10:00', items: [{ item: 'f01-m1' }] },
    { date: SAT, place: 'f02', start: '10:15', end: '10:45', items: [{ item: 'f02-m1' }] },
    { date: SAT, place: 'f04', start: '17:00', end: '18:00', items: [{ item: 'f04-m1' }] },
  ],
};
const usage = { inputTokens: 1000, outputTokens: 200, costUsd: 0.002 };
const withUsage = (turn: ModelTurn): ModelTurn => ({ ...turn, usage });

/** Phase A: one tool call, then the proposal. Phase B: the schedule. Each call reports tokens. */
function scriptedModel() {
  let phaseACalls = 0;
  return new FakeModelClient(() => (req: ModelRequest): ModelTurn => {
    if (req.system.includes('Phase A')) {
      return withUsage(
        phaseACalls++ === 0 ? toolCall('get_profile', { member: 'all' }) : final(PROPOSAL),
      );
    }
    return withUsage(final(ANSWER));
  });
}

const NAMES = ['Alice Nguyen', 'Alice', 'Nguyen', 'Binh Tran', 'Binh'];
const SECRETS = ['alice@example.com', 'binh@example.com', 'password-123', 'marking-password'];

interface Setup {
  app: App;
  db: Db;
  lines: string[];
  alice: string;
  observer: string;
  admin: string;
  groupId: number;
}

async function setup(model: FakeModelClient = scriptedModel()): Promise<Setup> {
  const db = openDb();
  seedRoles(db, 'marking-password');
  const lines: string[] = [];
  const app = createApp({
    db,
    data,
    sessionSecret: 'test-secret',
    log: createLogger({ db, write: (line) => lines.push(line) }),
    agent: { model },
    weather: async () => fixedWeather(),
  });
  const signUp = async (name: string, email: string) => {
    const res = await request(app)
      .post('/v1/auth/register')
      .send({ email, password: 'password-123', name });
    return `Bearer ${res.body.token as string}`;
  };
  const signIn = async (email: string) => {
    const res = await request(app)
      .post('/v1/auth/login')
      .send({ email, password: 'marking-password' });
    return `Bearer ${res.body.token as string}`;
  };
  const alice = await signUp('Alice Nguyen', 'alice@example.com');
  const binh = await signUp('Binh Tran', 'binh@example.com');
  const group = await request(app)
    .post('/v1/groups')
    .set('Authorization', alice)
    .send({ name: 'Saturday', totalVnd: 1_000_000 });
  const groupId = group.body.id as number;
  const inv = await request(app).post(`/v1/groups/${groupId}/invites`).set('Authorization', alice);
  await request(app)
    .post(`/v1/invites/${inv.body.token as string}/accept`)
    .set('Authorization', binh);
  for (const [auth, capVnd] of [
    [alice, 300_000],
    [binh, 150_000],
  ] as const) {
    const me = await request(app).get('/v1/me').set('Authorization', auth);
    await request(app)
      .put(`/v1/groups/${groupId}/members/${me.body.user.id as number}/spending-cap`)
      .set('Authorization', auth)
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ capVnd }));
  }
  return {
    app,
    db,
    lines,
    alice,
    observer: await signIn('observer@atp-demo.test'),
    admin: await signIn('admin@atp-demo.test'),
    groupId,
  };
}

/** Propose → confirm → build → save, as Alice. Returns the run id. */
async function fullPlan(s: Setup): Promise<string> {
  const p = await request(s.app)
    .post(`/v1/groups/${s.groupId}/agent/propose`)
    .set('Authorization', s.alice)
    .send({ date: SAT, start: '08:00', end: '22:00', note: 'Alice Nguyen loves museums' });
  expect(p.status).toBe(201);
  const id = p.body.id as string;
  await request(s.app)
    .post(`/v1/drafts/${id}/confirm-places`)
    .set('Authorization', s.alice)
    .send({ pinned: [], removed: [] });
  expect(
    (await request(s.app).post(`/v1/drafts/${id}/build`).set('Authorization', s.alice)).status,
  ).toBe(200);
  expect(
    (await request(s.app).post(`/v1/drafts/${id}/save`).set('Authorization', s.alice)).status,
  ).toBe(201);
  return `run_${id}`;
}

const allRows = (db: Db, table: string) =>
  JSON.stringify(db.prepare(`SELECT * FROM ${table}`).all());

describe('logger', () => {
  it('writes one JSON line to stdout and a logs row, with the request and run id of the context', () => {
    const db = openDb();
    const lines: string[] = [];
    const log = createLogger({
      db,
      write: (l) => lines.push(l),
      now: () => new Date('2026-12-22T10:00:00Z'),
    });
    withContext({ requestId: 'req_1' }, () => {
      setRunId('run_abc');
      log.info('agent.started', { groupId: 7, phase: 'propose' });
    });
    expect(lines).toHaveLength(1);
    const line = JSON.parse(lines[0]!);
    expect(line).toMatchObject({
      level: 'info',
      time: '2026-12-22T10:00:00.000Z',
      service: 'atp-web',
      requestId: 'req_1',
      runId: 'run_abc',
      event: 'agent.started',
      groupId: 7,
      phase: 'propose',
    });
    const row = db.prepare('SELECT * FROM logs').get() as Record<string, unknown>;
    expect(row).toMatchObject({
      level: 'info',
      event: 'agent.started',
      request_id: 'req_1',
      run_id: 'run_abc',
    });
  });

  it('drops name, email, password, token and key fields, and masks emails and keys inside values', () => {
    const db = openDb();
    const lines: string[] = [];
    const log = createLogger({ db, write: (l) => lines.push(l) });
    log.warn('x', {
      name: 'Alice Nguyen',
      email: 'alice@example.com',
      password: 'password-123',
      token: 'abc',
      apiKey: 'sk-ant-api03-secret',
      nested: { userName: 'Binh', ok: 1 },
      detail: 'mail alice@example.com, key sk-ant-api03-secret',
    });
    const out = lines.join('\n') + allRows(db, 'logs');
    for (const bad of ['Alice', 'Binh', 'alice@example.com', 'password-123', 'sk-ant', '"abc"']) {
      expect(out).not.toContain(bad);
    }
    expect(JSON.parse(lines[0]!).nested).toEqual({ ok: 1 });
  });
});

describe('request context', () => {
  it('gives every API response an X-Request-Id and logs the request with it', async () => {
    const s = await setup();
    const res = await request(s.app).get('/v1/places?limit=1');
    const requestId = res.headers['x-request-id'] as string;
    expect(requestId).toMatch(/^req_[0-9a-f]{16}$/);
    const row = s.db
      .prepare("SELECT * FROM logs WHERE event = 'http.request' AND request_id = ?")
      .get(requestId) as { fields: string } | undefined;
    expect(row).toBeDefined();
    expect(JSON.parse(row!.fields)).toMatchObject({
      method: 'GET',
      route: '/v1/places',
      status: 200,
    });
  });
});

describe('traces', () => {
  it('a plan leaves run, model, tool, validator and save spans under one run id, readable in /ops', async () => {
    const s = await setup();
    const runId = await fullPlan(s);
    const res = await request(s.app).get(`/v1/ops/runs/${runId}`).set('Authorization', s.observer);
    expect(res.status).toBe(200);
    type Span = {
      spanId: string;
      parentId: string | null;
      kind: string;
      name: string;
      ms: number;
      ok: boolean;
      attrs: Record<string, unknown>;
    };
    const spans = res.body.spans as Span[];
    const runs = spans.filter((x) => x.kind === 'run');
    expect(runs.map((x) => x.name)).toEqual(['propose', 'build']);
    const [proposeSpan, buildSpan] = runs;

    const models = spans.filter((x) => x.kind === 'model');
    expect(models).toHaveLength(3); // tool call + proposal, then the schedule
    expect(models[0]).toMatchObject({
      parentId: proposeSpan!.spanId,
      attrs: { inputTokens: 1000, outputTokens: 200, costUsd: 0.002 },
    });
    expect(models[2]!.parentId).toBe(buildSpan!.spanId);

    const tools = spans.filter((x) => x.kind === 'tool');
    expect(tools).toEqual([
      expect.objectContaining({
        name: 'get_profile',
        parentId: proposeSpan!.spanId,
        ok: true,
        attrs: expect.objectContaining({ structureOk: true }),
      }),
    ]);

    const save = spans.find((x) => x.kind === 'save');
    expect(save).toMatchObject({ ok: true });
    expect(spans.find((x) => x.kind === 'validator')).toMatchObject({
      parentId: save!.spanId,
      ok: true,
      attrs: { violations: 0 },
    });
    expect(buildSpan!.attrs).toMatchObject({ built: true, limitReached: null });

    // The log lines of the run come with it, among them the save event for criterion 4.
    const events = (res.body.logs as { event: string }[]).map((l) => l.event);
    expect(events).toContain('plan.saved');
  });

  it('finds runs by run id or request id, newest first', async () => {
    const s = await setup();
    const runId = await fullPlan(s);
    const list = await request(s.app).get('/v1/ops/runs').set('Authorization', s.admin);
    expect(list.status).toBe(200);
    expect(list.body.runs[0]).toMatchObject({ runId, built: true, modelCalls: 3, toolCalls: 1 });
    expect(list.body.runs[0].costUsd).toBeCloseTo(0.006);
    const found = await request(s.app).get(`/v1/ops/runs?q=${runId}`).set('Authorization', s.admin);
    expect(found.body.runs.map((r: { runId: string }) => r.runId)).toEqual([runId]);
  });

  it('a failed model call ends the run span as a model error', async () => {
    const s = await setup(
      new FakeModelClient(() => () => Promise.reject(new Error('credit balance is too low'))),
    );
    const p = await request(s.app)
      .post(`/v1/groups/${s.groupId}/agent/propose`)
      .set('Authorization', s.alice)
      .send({ date: SAT, start: '08:00', end: '22:00' });
    expect(p.status).toBe(503);
    const list = await request(s.app).get('/v1/ops/runs').set('Authorization', s.admin);
    expect(list.body.runs[0]).toMatchObject({ ok: false, error: 'model' });
  });
});

describe('no personal data in logs or traces (trap 2)', () => {
  it('a whole plan, a refused save and a failed sign-in leave no name, email, password or key', async () => {
    const s = await setup();
    await fullPlan(s);
    await request(s.app)
      .post('/v1/auth/login')
      .send({ email: 'alice@example.com', password: 'wrong-password' });
    const out = [s.lines.join('\n'), allRows(s.db, 'logs'), allRows(s.db, 'spans')].join('\n');
    expect(s.lines.length).toBeGreaterThan(5);
    for (const bad of [...NAMES, ...SECRETS, 'sk-ant']) expect(out).not.toContain(bad);
  });
});

describe('/ops access', () => {
  it('admin and observer read it; a member gets 403 and no session 401', async () => {
    const s = await setup();
    for (const path of ['/v1/ops/runs', '/v1/ops/metrics', '/v1/ops/alerts']) {
      expect((await request(s.app).get(path).set('Authorization', s.observer)).status).toBe(200);
      expect((await request(s.app).get(path).set('Authorization', s.admin)).status).toBe(200);
      expect((await request(s.app).get(path).set('Authorization', s.alice)).status).toBe(403);
      expect((await request(s.app).get(path)).status).toBe(401);
    }
  });
});

describe('metrics', () => {
  it('counts plans, plan time, tool structure, repairs, limits, model errors and spend from the spans', async () => {
    const s = await setup();
    await fullPlan(s);
    const res = await request(s.app)
      .get('/v1/ops/metrics?window=24h')
      .set('Authorization', s.observer);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      window: '24h',
      plans: 1,
      plansGood: 1,
      toolCalls: 1,
      toolStructureOkShare: 1,
      repairs: 0,
      limitStops: 0,
      modelErrors: 0,
      violationsBlocked: 0,
    });
    expect(res.body.planSeconds.p50).toBeGreaterThanOrEqual(0);
    expect(res.body.spendMonthUsd).toBeCloseTo(0.006);
    expect(Array.isArray(res.body.hourly)).toBe(true);
  });
});

describe('SLO alert (fake clock)', () => {
  const T0 = Date.parse('2026-12-22T10:00:00Z');
  /** One plan: a propose and a build run span, `ms` in all, ending at `at`. */
  const plan = (db: Db, runId: string, at: number, ms: number, ok = true) => {
    recordSpan(db, {
      runId,
      kind: 'run',
      name: 'propose',
      startedAt: at - ms,
      ms: ms / 2,
      ok: true,
      attrs: {},
    });
    recordSpan(db, {
      runId,
      kind: 'run',
      name: 'build',
      startedAt: at - ms / 2,
      ms: ms / 2,
      ok,
      attrs: ok ? { built: true, result: true, accepted: true } : { error: 'model' },
    });
  };
  const modelError = (db: Db, runId: string, at: number) =>
    recordSpan(db, {
      runId,
      kind: 'run',
      name: 'propose',
      startedAt: at - 1000,
      ms: 1000,
      ok: false,
      attrs: { error: 'model' },
    });

  function alerter(db: Db) {
    let t = T0;
    const sent: string[] = [];
    const a = createAlerter({
      db,
      now: () => new Date(t),
      notify: async (text) => void sent.push(text),
    });
    return { a, sent, advance: (ms: number) => (t += ms), at: () => t };
  }

  it('fires once when under 90% of at least 3 plans in the hour were built within 60 s, then resolves', async () => {
    const db = openDb();
    const { a, sent, advance, at } = alerter(db);
    plan(db, 'r1', at() - 5 * 60_000, 20_000);
    plan(db, 'r2', at() - 4 * 60_000, 75_000); // too slow
    expect(await a.check()).toEqual([]); // only 2 plans: not enough to judge
    plan(db, 'r3', at() - 3 * 60_000, 30_000);

    const fired: AlertChange[] = await a.check();
    expect(fired).toEqual([expect.objectContaining({ rule: 'slo', status: 'firing' })]);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatch(/SLO/);
    advance(60_000);
    expect(await a.check()).toEqual([]); // still firing: no second notification
    expect(sent).toHaveLength(1);

    advance(61 * 60_000); // the slow plan leaves the hour; good plans come in
    for (const r of ['r4', 'r5', 'r6']) plan(db, r, at() - 60_000, 10_000);
    expect(await a.check()).toEqual([expect.objectContaining({ rule: 'slo', status: 'resolved' })]);
    expect(sent).toHaveLength(2);

    const history = db.prepare('SELECT rule, fired_at, resolved_at FROM alerts').all() as {
      rule: string;
      fired_at: string;
      resolved_at: string | null;
    }[];
    expect(history).toEqual([
      {
        rule: 'slo',
        fired_at: new Date(T0).toISOString(),
        resolved_at: new Date(T0 + 62 * 60_000).toISOString(),
      },
    ]);
  });

  it('counts a failed plan as a miss', async () => {
    const db = openDb();
    const { a, at } = alerter(db);
    plan(db, 'r1', at() - 60_000, 10_000);
    plan(db, 'r2', at() - 60_000, 10_000);
    plan(db, 'r3', at() - 60_000, 10_000, false);
    expect(await a.check()).toEqual([expect.objectContaining({ rule: 'slo', status: 'firing' })]);
  });

  it('fires when 2 model errors happen within 10 minutes', async () => {
    const db = openDb();
    const { a, at, advance } = alerter(db);
    modelError(db, 'e1', at() - 9 * 60_000);
    expect(await a.check()).toEqual([]);
    modelError(db, 'e2', at() - 60_000);
    expect(await a.check()).toEqual([
      expect.objectContaining({ rule: 'model_errors', status: 'firing' }),
    ]);
    advance(10 * 60_000);
    expect(await a.check()).toEqual([
      expect.objectContaining({ rule: 'model_errors', status: 'resolved' }),
    ]);
  });

  it('a notification that fails is logged, and the alert row is still written', async () => {
    const db = openDb();
    const a = createAlerter({
      db,
      now: () => new Date(T0),
      notify: () => Promise.reject(new Error('discord down')),
    });
    modelError(db, 'e1', T0 - 60_000);
    modelError(db, 'e2', T0 - 30_000);
    expect(await a.check()).toHaveLength(1);
    expect(db.prepare('SELECT COUNT(*) AS n FROM alerts').get()).toEqual({ n: 1 });
  });

  it('/v1/ops/alerts shows the SLO now and the alert history', async () => {
    const s = await setup();
    const res = await request(s.app).get('/v1/ops/alerts').set('Authorization', s.observer);
    expect(res.body).toMatchObject({
      slo: { target: 0.9, thresholdSeconds: 60, windowMinutes: 60 },
      history: [],
    });
  });
});

describe('Discord notifier', () => {
  it('posts the text as the message content to the webhook', async () => {
    const calls: { url: string; body: unknown }[] = [];
    const notify = discordNotifier('https://discord.test/webhook', async (url, init) => {
      calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
      return new Response(null, { status: 204 });
    });
    await notify('SLO firing');
    expect(calls).toEqual([
      { url: 'https://discord.test/webhook', body: { content: 'SLO firing' } },
    ]);
  });

  it('rejects when Discord answers an error, so the caller can log it', async () => {
    const notify = discordNotifier(
      'https://discord.test/webhook',
      async () => new Response('no', { status: 404 }),
    );
    await expect(notify('x')).rejects.toThrow(/404/);
  });
});

// Bao's review of #64 (12 points, at ad6131d).
describe('review on #64', () => {
  const T0 = Date.parse('2026-12-23T10:00:00Z');
  const phase = (
    db: Db,
    runId: string,
    name: 'propose' | 'build',
    endAt: number,
    ms: number,
    attrs: Record<string, unknown>,
    ok = true,
  ) => recordSpan(db, { runId, kind: 'run', name, startedAt: endAt - ms, ms, ok, attrs });
  const good = { built: true, result: true, accepted: true, limitReached: null };

  it('1. a span that cannot be written never fails a plan or a save', async () => {
    const s = await setup();
    s.db.exec('DROP TABLE spans');
    await fullPlan(s); // propose 201, build 200, save 201
    const events = s.lines.map((l) => (JSON.parse(l) as { event: string }).event);
    expect(events).toContain('trace.write_failed');
  });

  it('2. a repair span keeps only how many problems there were, not their text', () => {
    const db = openDb();
    spansFromRunLog(
      db,
      'parent',
      () => new Date(T0),
    )({
      type: 'repair',
      runId: 'run_x',
      phase: 'build',
      round: 1,
      problems: ['member_1 spends 320000 VND, above their limit of 150000 VND'],
    });
    const row = db.prepare("SELECT attrs FROM spans WHERE kind = 'repair'").get() as {
      attrs: string;
    };
    expect(JSON.parse(row.attrs)).toMatchObject({ problems: 1 });
    expect(row.attrs).not.toMatch(/150000|320000|member_1/);
  });

  it('3. old log lines and spans are pruned, and the log table has a row cap', () => {
    const db = openDb();
    const now = new Date(T0);
    const day = 86_400_000;
    const insertLog = db.prepare(
      "INSERT INTO logs (time, level, event, fields) VALUES (?, 'info', 'x', '{}')",
    );
    insertLog.run(new Date(T0 - 15 * day).toISOString());
    for (let i = 0; i < 4; i++) insertLog.run(new Date(T0 - i * 1000).toISOString());
    phase(db, 'run_old', 'build', T0 - 63 * day, 1000, good);
    phase(db, 'run_new', 'build', T0 - day, 1000, good);

    pruneObs(db, now, { maxLogRows: 3 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM logs').get()).toEqual({ n: 3 });
    const runs = db.prepare('SELECT DISTINCT run_id FROM spans').all() as { run_id: string }[];
    expect(runs.map((r) => r.run_id)).toEqual(['run_new']);
  });

  const modelErrorSpans = (db: Db) => {
    phase(db, 'e1', 'propose', T0 - 60_000, 1000, { error: 'model' }, false);
    phase(db, 'e2', 'propose', T0 - 30_000, 1000, { error: 'model' }, false);
  };

  it('4. a firing message that could not be sent is sent again on the next check', async () => {
    const db = openDb();
    modelErrorSpans(db);
    const sent: string[] = [];
    let fail = true;
    const a = createAlerter({
      db,
      now: () => new Date(T0),
      notify: async (text) => {
        if (fail) throw new Error('discord down');
        sent.push(text);
      },
    });
    expect(await a.check()).toHaveLength(1);
    expect(sent).toEqual([]);
    fail = false;
    await a.check();
    expect(sent).toEqual([expect.stringMatching(/^\[atp-web\] FIRING: Model errors/)]);
    await a.check();
    expect(sent).toHaveLength(1); // sent once, not every minute
    expect(db.prepare('SELECT notified FROM alerts').get()).toEqual({ notified: 1 });
  });

  it('5. with no channel the history does not say anyone was notified', async () => {
    const db = openDb();
    modelErrorSpans(db);
    const lines: string[] = [];
    const a = createAlerter({
      db,
      now: () => new Date(T0),
      notify: null,
      log: createLogger({ write: (l) => lines.push(l) }),
    });
    expect(await a.check()).toHaveLength(1);
    await a.check();
    expect(db.prepare('SELECT notified FROM alerts').get()).toEqual({ notified: 0 });
    expect(lines.join('')).not.toContain('alert.notified');
  });

  it('6. a propose that stops on a limit with no proposal counts as a miss', async () => {
    // The model keeps calling tools and never proposes: the tool-call limit stops it.
    const s = await setup(
      new FakeModelClient(() => () => withUsage(toolCall('get_profile', { member: 'all' }))),
    );
    const p = await request(s.app)
      .post(`/v1/groups/${s.groupId}/agent/propose`)
      .set('Authorization', s.alice)
      .send({ date: SAT, start: '08:00', end: '22:00' });
    expect(p.status).toBeLessThan(500);
    const outcomes = planOutcomes(s.db, new Date(0), new Date(Date.now() + 60_000));
    expect(outcomes).toEqual([expect.objectContaining({ good: false })]);

    const db = openDb();
    for (const r of ['r1', 'r2', 'r3'])
      phase(db, r, 'propose', T0 - 60_000, 90_000, { result: false, limitReached: 'time' });
    expect(sloStatus(db, new Date(T0))).toMatchObject({ plans: 3, good: 0, failing: true });
  });

  it('7. each build of a draft is its own plan: propose + that build', () => {
    const db = openDb();
    phase(db, 'r1', 'propose', T0 - 5 * 60_000, 20_000, { result: true });
    phase(db, 'r1', 'build', T0 - 4 * 60_000, 25_000, good);
    phase(db, 'r1', 'build', T0 - 3 * 60_000, 25_000, good);
    const out = planOutcomes(db, new Date(T0 - 3_600_000), new Date(T0));
    expect(out.map((o) => [o.ms, o.good])).toEqual([
      [45_000, true],
      [45_000, true],
    ]);
  });

  it('8. a failed build is a miss, and the good retry after it is a good plan', () => {
    const db = openDb();
    phase(db, 'r1', 'propose', T0 - 5 * 60_000, 10_000, { result: true });
    phase(db, 'r1', 'build', T0 - 4 * 60_000, 5_000, { error: 'model' }, false);
    phase(db, 'r1', 'build', T0 - 3 * 60_000, 20_000, good);
    const out = planOutcomes(db, new Date(T0 - 3_600_000), new Date(T0));
    expect(out.map((o) => o.good)).toEqual([false, true]);
  });

  it('9. a schedule that still breaks a rule is not a good plan', () => {
    const db = openDb();
    phase(db, 'r1', 'propose', T0 - 5 * 60_000, 10_000, { result: true });
    phase(db, 'r1', 'build', T0 - 4 * 60_000, 30_000, {
      built: true,
      result: true,
      accepted: false,
      limitReached: 'repairs',
    });
    const out = planOutcomes(db, new Date(T0 - 3_600_000), new Date(T0));
    expect(out).toEqual([expect.objectContaining({ built: true, accepted: false, good: false })]);
  });

  it('10. the spend figure says it counts the planning agent only', async () => {
    const s = await setup();
    const res = await request(s.app).get('/v1/ops/metrics').set('Authorization', s.observer);
    expect(res.body).toMatchObject({ spendScope: 'planning' });
  });

  it('11. a search finds a run older than the 200 newest', async () => {
    const s = await setup();
    phase(s.db, 'run_old', 'build', T0 - 3_600_000, 1000, good);
    for (let i = 0; i < 205; i++) phase(s.db, `run_${i}`, 'build', T0 + i * 1000, 1000, good);
    const res = await request(s.app).get('/v1/ops/runs?q=run_old').set('Authorization', s.admin);
    expect(res.body.runs.map((r: { runId: string }) => r.runId)).toEqual(['run_old']);
  });

  it('12. a request the client gave up on is still logged, marked aborted', async () => {
    const lines: string[] = [];
    const app = express();
    app.use(requestContext(createLogger({ write: (l) => lines.push(l) })));
    app.get('/v1/slow', (_req, res) => {
      setTimeout(() => res.json({ ok: true }), 300);
    });
    const server = app.listen(0);
    const { port } = server.address() as AddressInfo;
    await new Promise<void>((resolve) => {
      const req = httpRequest({ port, path: '/v1/slow' });
      req.on('error', () => resolve());
      req.end();
      setTimeout(() => {
        req.destroy();
        resolve();
      }, 50);
    });
    await new Promise((r) => setTimeout(r, 500));
    server.close();
    const line = lines
      .map((l) => JSON.parse(l) as Record<string, unknown>)
      .find((l) => l.event === 'http.request');
    expect(line).toMatchObject({ route: '/v1/slow', aborted: true });
  });
});

describe('review on #66', () => {
  it('5. over the row cap, http.request lines go first, so plan events stay', () => {
    const db = openDb();
    const t = Date.parse('2026-12-23T10:00:00Z');
    const insert = db.prepare(
      "INSERT INTO logs (time, level, event, fields) VALUES (?, 'info', ?, '{}')",
    );
    insert.run(new Date(t - 60_000).toISOString(), 'plan.opened');
    for (let i = 0; i < 4; i++) insert.run(new Date(t - i * 1000).toISOString(), 'http.request');
    pruneObs(db, new Date(t), { maxLogRows: 3 });
    const events = (
      db.prepare('SELECT event FROM logs ORDER BY id').all() as { event: string }[]
    ).map((r) => r.event);
    expect(events).toEqual(['plan.opened', 'http.request', 'http.request']);
  });
});
