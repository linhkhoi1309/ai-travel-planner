// The sign-in rate limit (PA#4 task 1.5). Only failed sign-ins count: 10 per
// client address and email, 100 per client address, in a sliding 15 minutes.
// There is no limit on an email alone: the test accounts are public, and such
// a limit would let anyone lock their owner out.
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';
import { makePlaceData } from './fixtures/placeData.js';

const PASSWORD = 'correct horse battery';
const MINUTE = 60_000;

async function setup(options: { clientIpHeader?: string } = { clientIpHeader: 'x-real-ip' }) {
  let t = Date.parse('2026-12-16T08:00:00Z');
  const app = createApp({
    db: openDb(),
    data: makePlaceData(),
    sessionSecret: 'test-secret',
    now: () => new Date(t),
    loginLimits: { perIpAndEmail: 3, perIp: 5 },
    ...options,
  });
  for (const email of ['an@example.com', 'binh@example.com']) {
    await request(app).post('/v1/auth/register').send({ email, password: PASSWORD, name: 'An' });
  }
  const login = (password: string, email = 'an@example.com', ip = '203.0.113.1') =>
    request(app).post('/v1/auth/login').set('X-Real-IP', ip).send({ email, password });
  return { app, login, advance: (ms: number) => (t += ms) };
}

describe('POST /v1/auth/login rate limit', () => {
  it('after the allowed failures even the right password is 429 too-many-requests with Retry-After', async () => {
    const { login, advance } = await setup();
    expect((await login('wrong')).status).toBe(401);
    advance(5 * MINUTE);
    expect((await login('wrong')).status).toBe(401);
    expect((await login('wrong')).status).toBe(401);

    const res = await login(PASSWORD);
    expect(res.status).toBe(429);
    expect(res.type).toBe('application/problem+json');
    expect(res.body.type).toMatch(/too-many-requests$/);
    expect(Number(res.headers['retry-after'])).toBe(10 * 60);
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('the window slides: once Retry-After has passed the right password works', async () => {
    const { login, advance } = await setup();
    for (let i = 0; i < 3; i++) await login('wrong');
    advance(15 * MINUTE - 1000);
    expect((await login(PASSWORD)).status).toBe(429);
    advance(1000);
    expect((await login(PASSWORD)).status).toBe(200);
  });

  it('the same email from another address is not locked out', async () => {
    const { login } = await setup();
    for (let i = 0; i < 4; i++) await login('wrong');
    expect((await login(PASSWORD, 'an@example.com', '203.0.113.2')).status).toBe(200);
  });

  it('another email from the same address still works, until the address limit', async () => {
    const { login } = await setup();
    for (let i = 0; i < 3; i++) await login('wrong');
    expect((await login(PASSWORD, 'binh@example.com')).status).toBe(200);
    expect((await login('wrong', 'x1@example.com')).status).toBe(401);
    expect((await login('wrong', 'x2@example.com')).status).toBe(401);
    expect((await login(PASSWORD, 'binh@example.com')).status).toBe(429);
  });

  it('the email is compared without case or spaces, so writing it differently gives no new guesses', async () => {
    const { login } = await setup();
    await login('wrong', 'an@example.com');
    await login('wrong', 'AN@example.com');
    await login('wrong', ' An@Example.com ');
    expect((await login(PASSWORD)).status).toBe(429);
  });

  it('an unknown email is limited like a known one, so 429 does not tell which emails exist', async () => {
    const { login } = await setup();
    for (let i = 0; i < 3; i++) {
      expect((await login('wrong', 'nobody@example.com')).status).toBe(401);
    }
    expect((await login('wrong', 'nobody@example.com')).status).toBe(429);
  });

  it('a malformed body counts for the address: it costs a password hash too', async () => {
    const { app, login } = await setup();
    for (let i = 0; i < 5; i++) {
      const res = await request(app)
        .post('/v1/auth/login')
        .set('X-Real-IP', '203.0.113.1')
        .send({ email: 'not-an-email' });
      expect(res.status).toBe(401);
    }
    expect((await login(PASSWORD)).status).toBe(429);
  });

  it('successful sign-ins never count, and one clears the failures for that email', async () => {
    const { login } = await setup();
    for (let i = 0; i < 8; i++) expect((await login(PASSWORD)).status).toBe(200);
    await login('wrong');
    await login('wrong');
    expect((await login(PASSWORD)).status).toBe(200);
    await login('wrong');
    expect((await login(PASSWORD)).status).toBe(200);
  });

  it('without a trusted header a client cannot choose its address', async () => {
    const { login } = await setup({});
    for (let i = 0; i < 3; i++) await login('wrong', 'an@example.com', `203.0.113.${i}`);
    expect((await login(PASSWORD, 'an@example.com', '203.0.113.9')).status).toBe(429);
  });
});
