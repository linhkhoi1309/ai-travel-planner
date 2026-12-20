// Roles (PA#5 criteria 1 and 2): member, business, admin and observer. Every
// new account is a member; the marking accounts are seeded with the other
// roles; a route for some roles answers 403 forbidden to the rest.
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { requireRole } from '../src/auth/middleware.js';
import { sessionStore } from '../src/auth/sessions.js';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';
import { ROLE_ACCOUNTS, seedRoles } from '../src/seedDemo.js';
import { makePlaceData } from './fixtures/placeData.js';

describe('roles', () => {
  it('a new account is a member, and /v1/me says so', async () => {
    const app = createApp({ db: openDb(), data: makePlaceData(), sessionSecret: 's' });
    const reg = await request(app)
      .post('/v1/auth/register')
      .send({ email: 'an@example.com', password: 'password-123', name: 'An' });
    expect(reg.body.user.role).toBe('member');
    const me = await request(app).get('/v1/me').set('Authorization', `Bearer ${reg.body.token}`);
    expect(me.body.user).toMatchObject({ name: 'An', role: 'member' });
  });

  it('seeds one business, one admin and one observer account, once, that can sign in', async () => {
    const db = openDb();
    expect(seedRoles(db, 'marking-password')).toBe(3);
    expect(seedRoles(db, 'marking-password')).toBe(0);
    const app = createApp({ db, data: makePlaceData(), sessionSecret: 's' });
    for (const account of ROLE_ACCOUNTS) {
      const res = await request(app)
        .post('/v1/auth/login')
        .send({ email: account.email, password: 'marking-password' });
      expect(res.status).toBe(200);
      expect(res.body.user.role).toBe(account.role);
    }
    expect(ROLE_ACCOUNTS.map((a) => a.role).sort()).toEqual(['admin', 'business', 'observer']);
  });

  it('requireRole answers 403 forbidden to another role and 401 with no session', async () => {
    const db = openDb();
    seedRoles(db, 'marking-password');
    const sessions = sessionStore(db, 's', () => new Date());
    const app = express();
    app.get('/admin-only', requireRole(sessions, 'admin'), (_req, res) => {
      res.json({ ok: true });
    });
    const id = (email: string) =>
      (db.prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: number }).id;
    const admin = sessions.create(id('admin@atp-demo.test'));
    const business = sessions.create(id('business@atp-demo.test'));

    expect(
      (await request(app).get('/admin-only').set('Authorization', `Bearer ${admin}`)).status,
    ).toBe(200);
    const refused = await request(app)
      .get('/admin-only')
      .set('Authorization', `Bearer ${business}`);
    expect(refused.status).toBe(403);
    expect(refused.body.type).toMatch(/forbidden$/);
    expect((await request(app).get('/admin-only')).status).toBe(401);
  });
});
