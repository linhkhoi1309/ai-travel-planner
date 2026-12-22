// Your places (brief section 4, part 3; PA#5 criterion 2): a want-to-go list,
// check-ins with a map of visits, and reviews that need a check-in first. The
// grader tries a review without a check-in (refused) and with one.
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';
import { makePlaceData } from './fixtures/placeData.js';

type App = ReturnType<typeof createApp>;

function setup() {
  const db = openDb();
  let t = Date.parse('2026-12-21T03:00:00.000Z');
  const now = () => new Date(t);
  const app = createApp({ db, data: makePlaceData(), sessionSecret: 'test-secret', now });
  return { db, app, tick: (ms: number) => (t += ms) };
}

async function signUp(app: App, name: string) {
  const res = await request(app)
    .post('/v1/auth/register')
    .send({ email: `${name.toLowerCase()}@example.com`, password: 'password-123', name });
  expect(res.status).toBe(201);
  return { id: res.body.user.id as number, auth: `Bearer ${res.body.token as string}` };
}

describe('want to go', () => {
  it('adds, lists and removes a place; adding twice keeps one entry', async () => {
    const { app } = setup();
    const an = await signUp(app, 'An');
    expect(
      (await request(app).put('/v1/me/want-to-go/f01').set('Authorization', an.auth)).status,
    ).toBe(204);
    expect(
      (await request(app).put('/v1/me/want-to-go/f01').set('Authorization', an.auth)).status,
    ).toBe(204);

    let mine = await request(app).get('/v1/me/places').set('Authorization', an.auth);
    expect(mine.status).toBe(200);
    expect(mine.body.wantToGo).toEqual([
      expect.objectContaining({ placeId: 'f01', name: expect.any(String) }),
    ]);

    expect(
      (await request(app).delete('/v1/me/want-to-go/f01').set('Authorization', an.auth)).status,
    ).toBe(204);
    mine = await request(app).get('/v1/me/places').set('Authorization', an.auth);
    expect(mine.body.wantToGo).toEqual([]);
  });

  it('refuses an unknown place with 404 and a caller with no session with 401', async () => {
    const { app } = setup();
    const an = await signUp(app, 'An');
    const res = await request(app).put('/v1/me/want-to-go/nope').set('Authorization', an.auth);
    expect(res.status).toBe(404);
    expect(res.body.type).toMatch(/place-not-found$/);
    expect((await request(app).put('/v1/me/want-to-go/f01')).status).toBe(401);
    expect((await request(app).get('/v1/me/places')).status).toBe(401);
  });
});

describe('check-ins and the map of visits', () => {
  it('records a check-in with the place position, and the place becomes visited', async () => {
    const { app } = setup();
    const an = await signUp(app, 'An');
    const res = await request(app).post('/v1/places/f02/checkins').set('Authorization', an.auth);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ placeId: 'f02', at: '2026-12-21T03:00:00.000Z' });

    const mine = await request(app).get('/v1/me/places').set('Authorization', an.auth);
    expect(mine.body.visited).toEqual([
      expect.objectContaining({
        placeId: 'f02',
        checkins: 1,
        lastAt: '2026-12-21T03:00:00.000Z',
        lat: expect.any(Number),
        lon: expect.any(Number),
      }),
    ]);

    // The agent's get_profile reads visited places from the profile.
    const profile = await request(app).get('/v1/me/profile').set('Authorization', an.auth);
    expect(profile.body.visitedPlaceIds).toContain('f02');
  });

  it('counts a second check-in at the same place, a minute later', async () => {
    const { app, tick } = setup();
    const an = await signUp(app, 'An');
    await request(app).post('/v1/places/f02/checkins').set('Authorization', an.auth);
    tick(60_000);
    await request(app).post('/v1/places/f02/checkins').set('Authorization', an.auth);
    const mine = await request(app).get('/v1/me/places').set('Authorization', an.auth);
    expect(mine.body.visited).toHaveLength(1);
    expect(mine.body.visited[0]).toMatchObject({ checkins: 2, lastAt: '2026-12-21T03:01:00.000Z' });
  });

  it('refuses a check-in at an unknown place', async () => {
    const { app } = setup();
    const an = await signUp(app, 'An');
    const res = await request(app).post('/v1/places/nope/checkins').set('Authorization', an.auth);
    expect(res.status).toBe(404);
  });

  it("shows one user nothing of another user's places", async () => {
    const { app } = setup();
    const an = await signUp(app, 'An');
    const binh = await signUp(app, 'Binh');
    await request(app).post('/v1/places/f02/checkins').set('Authorization', an.auth);
    await request(app).put('/v1/me/want-to-go/f01').set('Authorization', an.auth);
    const mine = await request(app).get('/v1/me/places').set('Authorization', binh.auth);
    expect(mine.body).toEqual({ wantToGo: [], visited: [] });
  });
});

describe('reviews need a check-in', () => {
  it('refuses a review without a check-in with 403 no-checkin, and stores nothing', async () => {
    const { app } = setup();
    const an = await signUp(app, 'An');
    const res = await request(app)
      .post('/v1/places/f01/reviews')
      .set('Authorization', an.auth)
      .send({ rating: 5, text: 'Great museum' });
    expect(res.status).toBe(403);
    expect(res.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(res.body.type).toMatch(/no-checkin$/);

    const list = await request(app).get('/v1/places/f01/reviews');
    expect(list.body).toMatchObject({ count: 0, average: null, reviews: [] });
  });

  it('accepts a review after a check-in, and shows it to anyone', async () => {
    const { app } = setup();
    const an = await signUp(app, 'An');
    await request(app).post('/v1/places/f01/checkins').set('Authorization', an.auth);
    const res = await request(app)
      .post('/v1/places/f01/reviews')
      .set('Authorization', an.auth)
      .send({ rating: 4, text: 'Good, busy at noon' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ placeId: 'f01', rating: 4, text: 'Good, busy at noon' });

    const list = await request(app).get('/v1/places/f01/reviews');
    expect(list.status).toBe(200);
    expect(list.body).toMatchObject({ count: 1, average: 4 });
    expect(list.body.reviews[0]).toMatchObject({ rating: 4, author: 'An', mine: false });
    expect(list.body.reviews[0]).not.toHaveProperty('email');
  });

  it('a check-in at another place does not count', async () => {
    const { app } = setup();
    const an = await signUp(app, 'An');
    await request(app).post('/v1/places/f02/checkins').set('Authorization', an.auth);
    const res = await request(app)
      .post('/v1/places/f01/reviews')
      .set('Authorization', an.auth)
      .send({ rating: 3, text: '' });
    expect(res.status).toBe(403);
  });

  it('a second review by the same user replaces the first (200)', async () => {
    const { app } = setup();
    const an = await signUp(app, 'An');
    await request(app).post('/v1/places/f01/checkins').set('Authorization', an.auth);
    await request(app)
      .post('/v1/places/f01/reviews')
      .set('Authorization', an.auth)
      .send({ rating: 2, text: 'Meh' });
    const res = await request(app)
      .post('/v1/places/f01/reviews')
      .set('Authorization', an.auth)
      .send({ rating: 5, text: 'Better on a second visit' });
    expect(res.status).toBe(200);
    const list = await request(app).get('/v1/places/f01/reviews').set('Authorization', an.auth);
    expect(list.body).toMatchObject({ count: 1, average: 5 });
    expect(list.body.reviews[0]).toMatchObject({ mine: true, text: 'Better on a second visit' });
  });

  it('validates the rating (integer 1–5) and the text length, with field pointers', async () => {
    const { app } = setup();
    const an = await signUp(app, 'An');
    await request(app).post('/v1/places/f01/checkins').set('Authorization', an.auth);
    for (const body of [
      { rating: 0 },
      { rating: 6 },
      { rating: 4.5 },
      { rating: '5' },
      { rating: 5, text: 'x'.repeat(2001) },
    ]) {
      const res = await request(app)
        .post('/v1/places/f01/reviews')
        .set('Authorization', an.auth)
        .send(body);
      expect(res.status).toBe(400);
      expect(res.body.errors[0].pointer).toMatch(/^\/(rating|text)$/);
    }
  });

  it('needs a session to review (401) and a known place (404)', async () => {
    const { app } = setup();
    const an = await signUp(app, 'An');
    expect((await request(app).post('/v1/places/f01/reviews').send({ rating: 5 })).status).toBe(
      401,
    );
    const res = await request(app)
      .post('/v1/places/nope/reviews')
      .set('Authorization', an.auth)
      .send({ rating: 5 });
    expect(res.status).toBe(404);
  });

  it('GET /v1/me/places/:placeId tells the detail page what the caller has done there', async () => {
    const { app } = setup();
    const an = await signUp(app, 'An');
    let mine = await request(app).get('/v1/me/places/f01').set('Authorization', an.auth);
    expect(mine.body).toEqual({ wantToGo: false, checkins: 0, lastCheckinAt: null, review: null });
    await request(app).put('/v1/me/want-to-go/f01').set('Authorization', an.auth);
    await request(app).post('/v1/places/f01/checkins').set('Authorization', an.auth);
    await request(app)
      .post('/v1/places/f01/reviews')
      .set('Authorization', an.auth)
      .send({ rating: 5, text: 'Yes' });
    mine = await request(app).get('/v1/me/places/f01').set('Authorization', an.auth);
    expect(mine.body).toMatchObject({
      wantToGo: true,
      checkins: 1,
      lastCheckinAt: '2026-12-21T03:00:00.000Z',
      review: { rating: 5, text: 'Yes' },
    });
  });
});
