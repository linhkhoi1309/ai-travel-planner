// Sign-in and profiles on the database (task 1.2). Email + password (scrypt),
// a session as an httpOnly SameSite=Lax cookie, the same session usable as
// `Authorization: Bearer <token>` for curl. Passwords and session tokens are
// stored hashed. The PA#2 spending-cap contract tests keep their own stub.
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';
import { makePlaceData } from './fixtures/placeData.js';

const PASSWORD = 'correct horse battery';

function setup() {
  const db = openDb();
  const app = createApp({ db, data: makePlaceData(), sessionSecret: 'test-secret' });
  return { db, app };
}

async function register(
  app: ReturnType<typeof createApp>,
  email = 'an@example.com',
  name = 'An Nguyen',
) {
  return request(app).post('/v1/auth/register').send({ email, password: PASSWORD, name });
}

function sessionCookie(res: request.Response): string {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  const cookie = raw?.find((c) => c.startsWith('atp_session='));
  if (!cookie) throw new Error('no session cookie');
  return cookie;
}

describe('POST /v1/auth/register', () => {
  it('creates the user, signs them in with a cookie and returns a token', async () => {
    const { app } = setup();
    const res = await register(app);

    expect(res.status).toBe(201);
    expect(res.body.user).toEqual({
      id: expect.any(Number),
      email: 'an@example.com',
      name: 'An Nguyen',
    });
    expect(res.body.token).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(res.body)).not.toContain(PASSWORD);

    const cookie = sessionCookie(res);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\//);
  });

  it('stores the password as a scrypt hash, never in clear', async () => {
    const { app, db } = setup();
    await register(app);
    const row = db.prepare('SELECT password_hash FROM users').get() as { password_hash: string };
    expect(row.password_hash).toMatch(/^scrypt\$/);
    expect(row.password_hash).not.toContain(PASSWORD);
  });

  it('stores the session token hashed, so the table alone cannot sign anyone in', async () => {
    const { app, db } = setup();
    const res = await register(app);
    const rows = db.prepare('SELECT * FROM sessions').all();
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(res.body.token as string);
  });

  it('refuses an email already registered, in any case, with 409 email-taken', async () => {
    const { app } = setup();
    await register(app);
    const res = await register(app, 'AN@Example.com', 'Someone Else');
    expect(res.status).toBe(409);
    expect(res.type).toBe('application/problem+json');
    expect(res.body.type).toMatch(/email-taken$/);
  });

  it('refuses a bad email, a short password or a missing name with 400 naming each field', async () => {
    const { app } = setup();
    const res = await request(app)
      .post('/v1/auth/register')
      .send({ email: 'not-an-email', password: 'short' });
    expect(res.status).toBe(400);
    const pointers = (res.body.errors as { pointer: string }[]).map((e) => e.pointer).sort();
    expect(pointers).toEqual(['/email', '/name', '/password']);
  });
});

describe('POST /v1/auth/login and logout', () => {
  it('signs in with the right password; the cookie and the token both reach /v1/me', async () => {
    const { app } = setup();
    await register(app);
    const res = await request(app)
      .post('/v1/auth/login')
      .send({ email: 'An@example.com', password: PASSWORD });
    expect(res.status).toBe(200);

    const byCookie = await request(app).get('/v1/me').set('Cookie', sessionCookie(res));
    expect(byCookie.status).toBe(200);
    expect(byCookie.body.user.email).toBe('an@example.com');

    const byBearer = await request(app)
      .get('/v1/me')
      .set('Authorization', `Bearer ${res.body.token as string}`);
    expect(byBearer.status).toBe(200);
  });

  it('answers a wrong password and an unknown email the same way: 401 invalid-credentials', async () => {
    const { app } = setup();
    await register(app);
    const wrong = await request(app)
      .post('/v1/auth/login')
      .send({ email: 'an@example.com', password: 'wrong password' });
    const unknown = await request(app)
      .post('/v1/auth/login')
      .send({ email: 'nobody@example.com', password: PASSWORD });
    for (const res of [wrong, unknown]) {
      expect(res.status).toBe(401);
      expect(res.body.type).toMatch(/invalid-credentials$/);
    }
    expect(wrong.body.detail).toBe(unknown.body.detail);
  });

  it('logout ends the session for both the cookie and the token', async () => {
    const { app } = setup();
    const reg = await register(app);
    const token = reg.body.token as string;

    const out = await request(app).post('/v1/auth/logout').set('Authorization', `Bearer ${token}`);
    expect(out.status).toBe(204);
    expect(sessionCookie(out)).toMatch(/Max-Age=0/);

    expect((await request(app).get('/v1/me').set('Authorization', `Bearer ${token}`)).status).toBe(
      401,
    );
    expect((await request(app).get('/v1/me').set('Cookie', sessionCookie(reg))).status).toBe(401);
  });
});

describe('GET /v1/me', () => {
  it('answers 401 with no session, and with a made-up token', async () => {
    const { app } = setup();
    expect((await request(app).get('/v1/me')).status).toBe(401);
    const res = await request(app)
      .get('/v1/me')
      .set('Authorization', `Bearer ${'0'.repeat(64)}`);
    expect(res.status).toBe(401);
    expect(res.type).toBe('application/problem+json');
  });

  it('answers 401, not 500, to a cookie that is not valid percent-encoding', async () => {
    const { app } = setup();
    const res = await request(app).get('/v1/me').set('Cookie', 'atp_session=%E0%A4%A');
    expect(res.status).toBe(401);
    expect(res.type).toBe('application/problem+json');
    expect(res.body.type).toMatch(/unauthenticated$/);
  });

  it('does not accept the PA#2 stub token (a bare user id) on the new routes', async () => {
    const { app } = setup();
    const reg = await register(app);
    const res = await request(app)
      .get('/v1/me')
      .set('Authorization', `Bearer ${String(reg.body.user.id)}`);
    expect(res.status).toBe(401);
  });
});

describe('GET and PUT /v1/me/profile', () => {
  async function signedIn() {
    const { app } = setup();
    const reg = await register(app);
    return { app, auth: `Bearer ${reg.body.token as string}` };
  }

  it('starts empty and stores interests and visited places', async () => {
    const { app, auth } = await signedIn();
    const empty = await request(app).get('/v1/me/profile').set('Authorization', auth);
    expect(empty.status).toBe(200);
    expect(empty.body).toEqual({ interests: [], visitedPlaceIds: [] });

    const put = await request(app)
      .put('/v1/me/profile')
      .set('Authorization', auth)
      .send({ interests: ['history', 'food'], visitedPlaceIds: ['f01'] });
    expect(put.status).toBe(200);
    expect(put.body).toEqual({ interests: ['history', 'food'], visitedPlaceIds: ['f01'] });

    const again = await request(app).get('/v1/me/profile').set('Authorization', auth);
    expect(again.body).toEqual({ interests: ['history', 'food'], visitedPlaceIds: ['f01'] });
  });

  it('refuses an interest outside the data README list and an unknown place', async () => {
    const { app, auth } = await signedIn();
    const res = await request(app)
      .put('/v1/me/profile')
      .set('Authorization', auth)
      .send({ interests: ['skydiving'], visitedPlaceIds: ['p999'] });
    expect(res.status).toBe(400);
    const pointers = (res.body.errors as { pointer: string }[]).map((e) => e.pointer);
    expect(pointers).toContain('/interests/0');
    expect(pointers).toContain('/visitedPlaceIds/0');
  });

  it('answers 401 with no session', async () => {
    const { app } = setup();
    expect((await request(app).put('/v1/me/profile').send({ interests: [] })).status).toBe(401);
  });
});
