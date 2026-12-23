// Travel companions (brief section 4, part 10; PA#5 criterion 2): opt in, see
// other opted-in travellers with an AI match score, block and report. Only the
// two interest lists reach the model (brief section 3): never a name, an email
// or anything the user wrote. A score is cached per pair and interests; when
// the model fails, a plain overlap score is shown and labelled as such.
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { ModelClient, ModelRequest, ModelTurn } from '../src/agent/model.js';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';
import { seedRoles } from '../src/seedDemo.js';
import { makePlaceData } from './fixtures/placeData.js';

type App = ReturnType<typeof createApp>;

function fakeModel(answer: (req: ModelRequest) => string | Error) {
  const requests: ModelRequest[] = [];
  const model: ModelClient = {
    complete(req): Promise<ModelTurn> {
      requests.push(req);
      const out = answer(req);
      if (out instanceof Error) return Promise.reject(out);
      return Promise.resolve({
        kind: 'final',
        text: out,
        usage: { inputTokens: 50, outputTokens: 20 },
      });
    },
  };
  return { model, requests };
}

function setup(
  answer: (req: ModelRequest) => string | Error = () =>
    '{"score": 82, "reason": "Both love food and history."}',
) {
  const db = openDb();
  seedRoles(db, 'marking-password');
  const fake = fakeModel(answer);
  const app = createApp({
    db,
    data: makePlaceData(),
    sessionSecret: 'test-secret',
    agent: { model: fake.model },
  });
  return { db, app, ...fake };
}

async function traveller(app: App, name: string, interests: string[], optIn = true) {
  const res = await request(app)
    .post('/v1/auth/register')
    .send({
      email: `${name.toLowerCase().replace(/\s+/g, '.')}@example.com`,
      password: 'password-123',
      name,
    });
  const auth = `Bearer ${res.body.token as string}`;
  await request(app).put('/v1/me/profile').set('Authorization', auth).send({ interests });
  if (optIn) {
    const o = await request(app)
      .put('/v1/companions/me')
      .set('Authorization', auth)
      .send({ optIn: true });
    expect(o.status).toBe(200);
  }
  return { id: res.body.user.id as number, auth };
}

const list = (app: App, auth: string) =>
  request(app).get('/v1/companions').set('Authorization', auth);

describe('opting in', () => {
  it('starts opted out; shows nobody until you opt in; lists only opted-in others', async () => {
    const { app } = setup();
    const an = await traveller(app, 'An', ['food', 'history'], false);
    await traveller(app, 'Binh', ['food']);
    await traveller(app, 'Chi', ['art'], false);
    expect(
      (await request(app).get('/v1/companions/me').set('Authorization', an.auth)).body,
    ).toEqual({ optIn: false });
    expect((await list(app, an.auth)).body).toEqual({ optIn: false, matches: [] });

    await request(app).put('/v1/companions/me').set('Authorization', an.auth).send({ optIn: true });
    const res = await list(app, an.auth);
    expect(res.status).toBe(200);
    expect(res.body.matches.map((m: { name: string }) => m.name)).toEqual(['Binh']);
    expect(res.body.matches[0]).toMatchObject({
      interests: ['food'],
      score: 82,
      reason: expect.any(String),
      source: 'model',
    });
    expect(JSON.stringify(res.body)).not.toMatch(/@example\.com/);
  });

  it('validates optIn as a boolean; 401 without a session', async () => {
    const { app } = setup();
    const an = await traveller(app, 'An', [], false);
    const bad = await request(app)
      .put('/v1/companions/me')
      .set('Authorization', an.auth)
      .send({ optIn: 'yes' });
    expect(bad.status).toBe(400);
    expect(bad.body.errors[0].pointer).toBe('/optIn');
    expect((await request(app).get('/v1/companions')).status).toBe(401);
  });
});

describe('the AI match score', () => {
  it('sends the model the two interest lists only: no name, email or user id', async () => {
    const { app, requests } = setup();
    const an = await traveller(app, 'An Nguyen', ['food', 'history']);
    await traveller(app, 'Binh Tran', ['food', 'art']);
    await list(app, an.auth);
    expect(requests).toHaveLength(1);
    const sent = JSON.stringify(requests[0]);
    for (const secret of [
      'An Nguyen',
      'Binh Tran',
      'Nguyen',
      'Tran',
      '@example.com',
      'an nguyen',
    ]) {
      expect(sent.toLowerCase()).not.toContain(secret.toLowerCase());
    }
    expect(sent).toContain('history');
    expect(sent).toContain('art');
    expect(requests[0]!.tools).toEqual([]);
  });

  it('caches the score per pair: listing again, from either side, makes no new call', async () => {
    const { app, requests } = setup();
    const an = await traveller(app, 'An', ['food']);
    const binh = await traveller(app, 'Binh', ['food']);
    await list(app, an.auth);
    await list(app, an.auth);
    await list(app, binh.auth);
    expect(requests).toHaveLength(1);
  });

  it('scores again when an interest list changes', async () => {
    const { app, requests } = setup();
    const an = await traveller(app, 'An', ['food']);
    await traveller(app, 'Binh', ['food']);
    await list(app, an.auth);
    await request(app)
      .put('/v1/me/profile')
      .set('Authorization', an.auth)
      .send({ interests: ['art'] });
    await list(app, an.auth);
    expect(requests).toHaveLength(2);
  });

  it('falls back to the interest overlap, labelled, when the model fails or answers nonsense', async () => {
    for (const answer of [
      () => new Error('529 overloaded'),
      () => 'I think they match!',
      () => '{"score": 150, "reason": "x"}',
    ]) {
      const { app } = setup(answer);
      const an = await traveller(app, 'An', ['food', 'history']);
      await traveller(app, 'Binh', ['food', 'art']);
      const res = await list(app, an.auth);
      expect(res.status).toBe(200);
      // |{food}| / |{food, history, art}| = 33%
      expect(res.body.matches[0]).toMatchObject({ score: 33, source: 'fallback' });
    }
  });

  it('does not keep a fallback score: the next list asks the model again, then caches', async () => {
    let down = true;
    const { app, requests } = setup(() =>
      down ? new Error('529 overloaded') : '{"score": 82, "reason": "Both love food."}',
    );
    const an = await traveller(app, 'An', ['food', 'history']);
    await traveller(app, 'Binh', ['food', 'art']);
    expect((await list(app, an.auth)).body.matches[0]).toMatchObject({
      score: 33,
      source: 'fallback',
    });
    down = false;
    expect((await list(app, an.auth)).body.matches[0]).toMatchObject({
      score: 82,
      source: 'model',
    });
    await list(app, an.auth);
    expect(requests).toHaveLength(2);
  });

  it('sorts matches by score, highest first', async () => {
    const { app } = setup((req) => {
      const text = JSON.stringify(req.messages);
      return text.includes('nightlife')
        ? '{"score": 20, "reason": "Little in common."}'
        : '{"score": 90, "reason": "Same tastes."}';
    });
    const an = await traveller(app, 'An', ['food']);
    await traveller(app, 'Binh', ['nightlife']);
    await traveller(app, 'Chi', ['food']);
    const res = await list(app, an.auth);
    expect(res.body.matches.map((m: { name: string; score: number }) => [m.name, m.score])).toEqual(
      [
        ['Chi', 90],
        ['Binh', 20],
      ],
    );
  });
});

describe('block and report', () => {
  it('a block hides both people from each other, and can be undone', async () => {
    const { app } = setup();
    const an = await traveller(app, 'An', ['food']);
    const binh = await traveller(app, 'Binh', ['food']);
    expect(
      (await request(app).post(`/v1/companions/${binh.id}/block`).set('Authorization', an.auth))
        .status,
    ).toBe(204);
    expect((await list(app, an.auth)).body.matches).toEqual([]);
    expect((await list(app, binh.auth)).body.matches).toEqual([]);
    const blocked = await request(app).get('/v1/companions/blocked').set('Authorization', an.auth);
    expect(blocked.body.blocked).toEqual([
      expect.objectContaining({ userId: binh.id, name: 'Binh' }),
    ]);
    expect(
      (await request(app).delete(`/v1/companions/${binh.id}/block`).set('Authorization', an.auth))
        .status,
    ).toBe(204);
    expect((await list(app, an.auth)).body.matches).toHaveLength(1);
  });

  it('refuses to block yourself or an unknown user', async () => {
    const { app } = setup();
    const an = await traveller(app, 'An', ['food']);
    expect(
      (await request(app).post(`/v1/companions/${an.id}/block`).set('Authorization', an.auth))
        .status,
    ).toBe(400);
    expect(
      (await request(app).post('/v1/companions/9999/block').set('Authorization', an.auth)).status,
    ).toBe(404);
  });

  it('a report is stored for the admin, with a reason; members cannot read reports', async () => {
    const { app } = setup();
    const an = await traveller(app, 'An', ['food']);
    const binh = await traveller(app, 'Binh', ['food']);
    const res = await request(app)
      .post(`/v1/companions/${binh.id}/report`)
      .set('Authorization', an.auth)
      .send({ reason: 'spam', note: 'Sends ads' });
    expect(res.status).toBe(201);
    const bad = await request(app)
      .post(`/v1/companions/${binh.id}/report`)
      .set('Authorization', an.auth)
      .send({ reason: 'meh' });
    expect(bad.status).toBe(400);

    const admin = await request(app)
      .post('/v1/auth/login')
      .send({ email: 'admin@atp-demo.test', password: 'marking-password' });
    const reports = await request(app)
      .get('/v1/admin/user-reports')
      .set('Authorization', `Bearer ${admin.body.token}`);
    expect(reports.status).toBe(200);
    expect(reports.body.reports).toEqual([
      expect.objectContaining({
        reporter: 'An',
        reported: 'Binh',
        reason: 'spam',
        note: 'Sends ads',
      }),
    ]);
    expect(
      (await request(app).get('/v1/admin/user-reports').set('Authorization', an.auth)).status,
    ).toBe(403);
  });
});
