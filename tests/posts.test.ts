// Posts (brief section 4, part 9; PA#5 criterion 2): a moment post from any
// member, a promotional post from a business account that nobody else sees
// until an admin approves it, likes and comments. The agent never reads posts
// (PA#4 test 2.6 keeps checking that no promotional text reaches the model).
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';
import { seedRoles } from '../src/seedDemo.js';
import { makePlaceData } from './fixtures/placeData.js';

type App = ReturnType<typeof createApp>;

function setup() {
  const db = openDb();
  seedRoles(db, 'marking-password');
  let t = Date.parse('2026-12-21T03:00:00.000Z');
  const app = createApp({
    db,
    data: makePlaceData(),
    sessionSecret: 'test-secret',
    now: () => new Date((t += 1000)),
  });
  return { db, app };
}

async function signUp(app: App, name: string) {
  const res = await request(app)
    .post('/v1/auth/register')
    .send({ email: `${name.toLowerCase()}@example.com`, password: 'password-123', name });
  return `Bearer ${res.body.token as string}`;
}

async function signIn(app: App, who: 'business' | 'admin' | 'observer') {
  const res = await request(app)
    .post('/v1/auth/login')
    .send({ email: `${who}@atp-demo.test`, password: 'marking-password' });
  expect(res.status).toBe(200);
  return `Bearer ${res.body.token as string}`;
}

const post = (app: App, auth: string, body: object) =>
  request(app).post('/v1/posts').set('Authorization', auth).send(body);
const feed = (app: App, auth: string) => request(app).get('/v1/posts').set('Authorization', auth);

describe('moment posts', () => {
  it('a member posts a moment; everyone signed in sees it at once, newest first', async () => {
    const { app } = setup();
    const an = await signUp(app, 'An');
    const binh = await signUp(app, 'Binh');
    const first = await post(app, an, {
      kind: 'moment',
      text: 'Sunset at Thu Thiem',
      placeId: 'f01',
    });
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ kind: 'moment', status: 'published', placeId: 'f01' });
    await post(app, binh, { kind: 'moment', text: 'Bánh mì time' });

    const res = await feed(app, binh);
    expect(res.status).toBe(200);
    expect(res.body.posts.map((p: { text: string }) => p.text)).toEqual([
      'Bánh mì time',
      'Sunset at Thu Thiem',
    ]);
    expect(res.body.posts[1]).toMatchObject({
      author: 'An',
      placeName: expect.any(String),
      likes: 0,
      likedByMe: false,
      comments: 0,
    });
    expect(JSON.stringify(res.body)).not.toMatch(/@example\.com/);
  });

  it('validates kind, text and place, with field pointers; 401 without a session', async () => {
    const { app } = setup();
    const an = await signUp(app, 'An');
    for (const body of [
      { kind: 'ad', text: 'x' },
      { kind: 'moment', text: '' },
      { kind: 'moment', text: 'x'.repeat(1001) },
      { kind: 'moment', text: 'x', placeId: 'nope' },
    ]) {
      const res = await post(app, an, body);
      expect(res.status).toBe(400);
      expect(res.body.errors[0].pointer).toMatch(/^\/(kind|text|placeId)$/);
    }
    expect((await request(app).post('/v1/posts').send({ kind: 'moment', text: 'x' })).status).toBe(
      401,
    );
    expect((await request(app).get('/v1/posts')).status).toBe(401);
  });

  it('an observer reads but cannot post (403 forbidden)', async () => {
    const { app } = setup();
    const observer = await signIn(app, 'observer');
    const res = await post(app, observer, { kind: 'moment', text: 'hi' });
    expect(res.status).toBe(403);
    expect((await feed(app, observer)).status).toBe(200);
  });
});

describe('promotional posts need an admin', () => {
  it('only a business account may post a promotion (403 forbidden for a member)', async () => {
    const { app } = setup();
    const an = await signUp(app, 'An');
    const res = await post(app, an, { kind: 'promo', text: '50% off' });
    expect(res.status).toBe(403);
    expect(res.body.type).toMatch(/forbidden$/);
  });

  it('a promotion waits for approval: only its author sees it, as pending', async () => {
    const { app } = setup();
    const business = await signIn(app, 'business');
    const an = await signUp(app, 'An');
    const res = await post(app, business, {
      kind: 'promo',
      text: '50% off cà phê',
      placeId: 'f05',
    });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('pending');
    expect((await feed(app, an)).body.posts).toEqual([]);
    expect((await feed(app, business)).body.posts).toEqual([
      expect.objectContaining({ kind: 'promo', status: 'pending' }),
    ]);
    // Nobody can like or comment on a post they cannot see.
    const id = res.body.id as number;
    expect((await request(app).put(`/v1/posts/${id}/like`).set('Authorization', an)).status).toBe(
      404,
    );
  });

  it('an admin sees the queue and approves; then everyone sees it, marked as a promotion', async () => {
    const { app } = setup();
    const business = await signIn(app, 'business');
    const admin = await signIn(app, 'admin');
    const an = await signUp(app, 'An');
    const { body } = await post(app, business, { kind: 'promo', text: 'Free tea' });

    const queue = await request(app).get('/v1/admin/posts').set('Authorization', admin);
    expect(queue.status).toBe(200);
    expect(queue.body.posts).toEqual([expect.objectContaining({ id: body.id, status: 'pending' })]);

    const ok = await request(app)
      .post(`/v1/admin/posts/${body.id}/approve`)
      .set('Authorization', admin);
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe('approved');
    expect((await feed(app, an)).body.posts).toEqual([
      expect.objectContaining({
        id: body.id,
        kind: 'promo',
        status: 'approved',
        authorRole: 'business',
      }),
    ]);
    expect(
      (await request(app).get('/v1/admin/posts').set('Authorization', admin)).body.posts,
    ).toEqual([]);
  });

  it('a rejected promotion stays hidden from everyone but its author', async () => {
    const { app } = setup();
    const business = await signIn(app, 'business');
    const admin = await signIn(app, 'admin');
    const an = await signUp(app, 'An');
    const { body } = await post(app, business, { kind: 'promo', text: 'Spam' });
    const no = await request(app)
      .post(`/v1/admin/posts/${body.id}/reject`)
      .set('Authorization', admin);
    expect(no.body.status).toBe('rejected');
    expect((await feed(app, an)).body.posts).toEqual([]);
    expect((await feed(app, business)).body.posts[0].status).toBe('rejected');
  });

  it('the queue and the decisions are for admins only', async () => {
    const { app } = setup();
    const business = await signIn(app, 'business');
    const { body } = await post(app, business, { kind: 'promo', text: 'x' });
    expect((await request(app).get('/v1/admin/posts').set('Authorization', business)).status).toBe(
      403,
    );
    expect(
      (await request(app).post(`/v1/admin/posts/${body.id}/approve`).set('Authorization', business))
        .status,
    ).toBe(403);
    const admin = await signIn(app, 'admin');
    expect(
      (await request(app).post('/v1/admin/posts/999/approve').set('Authorization', admin)).status,
    ).toBe(404);
  });
});

describe('likes and comments', () => {
  it('likes once per user, unlikes, and counts', async () => {
    const { app } = setup();
    const an = await signUp(app, 'An');
    const binh = await signUp(app, 'Binh');
    const { body } = await post(app, an, { kind: 'moment', text: 'x' });
    expect(
      (await request(app).put(`/v1/posts/${body.id}/like`).set('Authorization', binh)).status,
    ).toBe(204);
    expect(
      (await request(app).put(`/v1/posts/${body.id}/like`).set('Authorization', binh)).status,
    ).toBe(204);
    await request(app).put(`/v1/posts/${body.id}/like`).set('Authorization', an);
    let mine = (await feed(app, binh)).body.posts[0];
    expect(mine).toMatchObject({ likes: 2, likedByMe: true });
    expect(
      (await request(app).delete(`/v1/posts/${body.id}/like`).set('Authorization', binh)).status,
    ).toBe(204);
    mine = (await feed(app, binh)).body.posts[0];
    expect(mine).toMatchObject({ likes: 1, likedByMe: false });
  });

  it('an observer cannot like or unlike (403 forbidden); the count stays 0', async () => {
    const { app } = setup();
    const an = await signUp(app, 'An');
    const observer = await signIn(app, 'observer');
    const { body } = await post(app, an, { kind: 'moment', text: 'x' });
    const like = await request(app).put(`/v1/posts/${body.id}/like`).set('Authorization', observer);
    expect(like.status).toBe(403);
    expect(like.body.type).toMatch(/forbidden$/);
    const unlike = await request(app)
      .delete(`/v1/posts/${body.id}/like`)
      .set('Authorization', observer);
    expect(unlike.status).toBe(403);
    expect((await feed(app, observer)).body.posts[0]).toMatchObject({ likes: 0, likedByMe: false });
  });

  it('comments in order, with the author name; empty text is 400', async () => {
    const { app } = setup();
    const an = await signUp(app, 'An');
    const binh = await signUp(app, 'Binh');
    const { body } = await post(app, an, { kind: 'moment', text: 'x' });
    const c1 = await request(app)
      .post(`/v1/posts/${body.id}/comments`)
      .set('Authorization', binh)
      .send({ text: 'Nice!' });
    expect(c1.status).toBe(201);
    await request(app)
      .post(`/v1/posts/${body.id}/comments`)
      .set('Authorization', an)
      .send({ text: 'Thanks' });
    const bad = await request(app)
      .post(`/v1/posts/${body.id}/comments`)
      .set('Authorization', an)
      .send({ text: ' ' });
    expect(bad.status).toBe(400);
    const list = await request(app).get(`/v1/posts/${body.id}/comments`).set('Authorization', an);
    expect(list.body.comments).toEqual([
      expect.objectContaining({ author: 'Binh', text: 'Nice!' }),
      expect.objectContaining({ author: 'An', text: 'Thanks' }),
    ]);
    expect((await feed(app, an)).body.posts[0].comments).toBe(2);
  });
});
