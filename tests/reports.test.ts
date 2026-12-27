// Report a problem (brief section 4, part 8; PA#5 criterion 2): a member
// reports a stop of a saved plan as closed, wrongly priced, too far or a bad
// fit. The report is linked to the agent run that made the plan: it shows in
// the report list with that run's id, and a 'report' line goes into the run's
// log. A plan of another group is 404, like the plans themselves.
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { RunLogRecord } from '../src/agent/loop.js';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';
import { recordSpan } from '../src/obs/trace.js';
import { seedRoles } from '../src/seedDemo.js';
import { FakeModelClient } from './fixtures/fakeModel.js';
import { makePlaceData } from './fixtures/placeData.js';

type App = ReturnType<typeof createApp>;

async function setup() {
  const db = openDb();
  seedRoles(db, 'marking-password');
  const log: RunLogRecord[] = [];
  const app = createApp({
    db,
    data: makePlaceData(),
    sessionSecret: 'test-secret',
    now: () => new Date('2026-12-21T03:00:00.000Z'),
    agent: { model: new FakeModelClient([]), onRunLog: (r) => log.push(r) },
  });
  const signUp = async (name: string) => {
    const res = await request(app)
      .post('/v1/auth/register')
      .send({ email: `${name.toLowerCase()}@example.com`, password: 'password-123', name });
    return { id: res.body.user.id as number, auth: `Bearer ${res.body.token as string}` };
  };
  const an = await signUp('An');
  const binh = await signUp('Binh');
  const eve = await signUp('Eve');
  const g = await request(app)
    .post('/v1/groups')
    .set('Authorization', an.auth)
    .send({ name: 'G', totalVnd: 1_000_000 });
  const groupId = g.body.id as number;
  const inv = await request(app)
    .post(`/v1/groups/${groupId}/invites`)
    .set('Authorization', an.auth);
  await request(app)
    .post(`/v1/invites/${inv.body.token as string}/accept`)
    .set('Authorization', binh.auth);

  // A saved plan made by the agent from draft d0…01 (the run is run_<draftId>).
  const draftId = 'd'.padEnd(32, '1');
  const schedule = {
    stops: [
      { date: '2026-12-12', place_id: 'f01', start: '08:00', end: '10:00', item_ids: ['f01-m1'] },
      { date: '2026-12-12', place_id: 'f02', start: '10:15', end: '10:45', item_ids: ['f02-m1'] },
    ],
  };
  db.prepare(
    `INSERT INTO drafts (id, owner_id, group_id, status, request, schedule, budget, created_at, updated_at)
     VALUES (?, ?, ?, 'built', '{}', ?, '{}', 'x', 'x')`,
  ).run(draftId, an.id, groupId, JSON.stringify(schedule));
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO plans (group_id, status, cost_per_member, draft_id, schedule, cost, saved_by, saved_at)
       VALUES (?, 'saved', '{}', ?, ?, '{}', ?, 'x')`,
    )
    .run(groupId, draftId, JSON.stringify(schedule), an.id);
  return {
    app,
    db,
    log,
    an,
    binh,
    eve,
    groupId,
    planId: Number(lastInsertRowid),
    runId: `run_${draftId}`,
  };
}

const report = (app: App, auth: string, planId: number, body: object) =>
  request(app).post(`/v1/plans/${planId}/reports`).set('Authorization', auth).send(body);

describe('POST /v1/plans/:planId/reports', () => {
  it('a member reports a stop as closed; it is linked to the run and logged in it', async () => {
    const s = await setup();
    const res = await report(s.app, s.binh.auth, s.planId, {
      stopIndex: 1,
      kind: 'closed',
      note: 'Shut for renovation',
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      planId: s.planId,
      stopIndex: 1,
      placeId: 'f02',
      kind: 'closed',
      note: 'Shut for renovation',
      runId: s.runId,
      createdAt: '2026-12-21T03:00:00.000Z',
    });
    expect(s.log).toContainEqual(
      expect.objectContaining({
        type: 'report',
        runId: s.runId,
        reportId: res.body.id,
        stopIndex: 1,
        placeId: 'f02',
        kind: 'closed',
      }),
    );
    // The run log never holds who reported (names and emails stay out of logs).
    expect(JSON.stringify(s.log)).not.toMatch(/Binh|example\.com/);
  });

  it("the report is a line in the run's log on /ops/runs/<runId>, without the reporter's name or note", async () => {
    const s = await setup();
    // The run page lists a run by its spans; the plan's own Save leaves one.
    recordSpan(s.db, {
      runId: s.runId,
      kind: 'save',
      name: 'save',
      startedAt: Date.parse('2026-12-21T02:00:00.000Z'),
      ms: 5,
      ok: true,
      attrs: {},
    });
    const made = await report(s.app, s.binh.auth, s.planId, {
      stopIndex: 1,
      kind: 'closed',
      note: 'Ask Binh, binh@example.com',
    });
    const login = await request(s.app)
      .post('/v1/auth/login')
      .send({ email: 'observer@atp-demo.test', password: 'marking-password' });
    const run = await request(s.app)
      .get(`/v1/ops/runs/${s.runId}`)
      .set('Authorization', `Bearer ${login.body.token as string}`);
    expect(run.status).toBe(200);
    const lines = (run.body.logs as { event: string }[]).filter((l) => l.event === 'plan.reported');
    expect(lines).toEqual([
      expect.objectContaining({
        runId: s.runId,
        fields: {
          reportId: made.body.id,
          planId: s.planId,
          stopIndex: 1,
          placeId: 'f02',
          kind: 'closed',
        },
      }),
    ]);
    expect(JSON.stringify(run.body.logs)).not.toMatch(/Binh|example\.com/);
  });

  it('accepts a wrong price with the item, and validates kind, stop and note', async () => {
    const s = await setup();
    const ok = await report(s.app, s.an.auth, s.planId, {
      stopIndex: 0,
      kind: 'wrong_price',
      note: 'Ticket is 80k now',
    });
    expect(ok.status).toBe(201);
    for (const body of [
      { stopIndex: 0, kind: 'boring' },
      { stopIndex: 5, kind: 'closed' },
      { stopIndex: -1, kind: 'closed' },
      { stopIndex: 0, kind: 'closed', note: 'x'.repeat(501) },
    ]) {
      const res = await report(s.app, s.an.auth, s.planId, body);
      expect(res.status).toBe(400);
      expect(res.body.errors[0].pointer).toMatch(/^\/(kind|stopIndex|note)$/);
    }
  });

  it('a plan of another group is 404; no session is 401', async () => {
    const s = await setup();
    expect(
      (await report(s.app, s.eve.auth, s.planId, { stopIndex: 0, kind: 'closed' })).status,
    ).toBe(404);
    expect((await report(s.app, s.an.auth, 9999, { stopIndex: 0, kind: 'closed' })).status).toBe(
      404,
    );
    expect(
      (
        await request(s.app)
          .post(`/v1/plans/${s.planId}/reports`)
          .send({ stopIndex: 0, kind: 'closed' })
      ).status,
    ).toBe(401);
  });
});

describe('GET /v1/reports', () => {
  it("members see their groups' reports, with the place and the run id; others see none", async () => {
    const s = await setup();
    await report(s.app, s.binh.auth, s.planId, { stopIndex: 1, kind: 'closed' });
    const mine = await request(s.app).get('/v1/reports').set('Authorization', s.an.auth);
    expect(mine.status).toBe(200);
    expect(mine.body.reports).toEqual([
      expect.objectContaining({
        planId: s.planId,
        groupId: s.groupId,
        placeId: 'f02',
        placeName: 'Place f02',
        kind: 'closed',
        runId: s.runId,
        reporter: 'Binh',
      }),
    ]);
    const eve = await request(s.app).get('/v1/reports').set('Authorization', s.eve.auth);
    expect(eve.body.reports).toEqual([]);
  });

  it('the admin and the observer see every report', async () => {
    const s = await setup();
    await report(s.app, s.binh.auth, s.planId, { stopIndex: 0, kind: 'too_far' });
    for (const who of ['admin', 'observer']) {
      const login = await request(s.app)
        .post('/v1/auth/login')
        .send({ email: `${who}@atp-demo.test`, password: 'marking-password' });
      const res = await request(s.app)
        .get('/v1/reports')
        .set('Authorization', `Bearer ${login.body.token}`);
      expect(res.body.reports).toHaveLength(1);
    }
  });

  it('GET /v1/runs/:runId/reports lists the reports of one run, for whoever may see it', async () => {
    const s = await setup();
    await report(s.app, s.binh.auth, s.planId, { stopIndex: 1, kind: 'bad_fit' });
    const res = await request(s.app)
      .get(`/v1/runs/${s.runId}/reports`)
      .set('Authorization', s.an.auth);
    expect(res.status).toBe(200);
    expect(res.body.reports).toEqual([expect.objectContaining({ stopIndex: 1, kind: 'bad_fit' })]);
    expect(
      (await request(s.app).get(`/v1/runs/${s.runId}/reports`).set('Authorization', s.eve.auth))
        .body.reports,
    ).toEqual([]);
  });
});
