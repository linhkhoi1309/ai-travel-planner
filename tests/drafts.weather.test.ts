// With no forecast at all, the agent does not plan as if it were dry and Save
// does not skip V5: both answer 503 weather-unavailable (task 2.5, with the
// live forecast of src/weather/openMeteo.ts).
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';
import { WeatherUnavailableError } from '../src/weather/openMeteo.js';
import { FakeModelClient, final } from './fixtures/fakeModel.js';
import { makePlaceData } from './fixtures/placeData.js';

describe('no forecast: 503 weather-unavailable', () => {
  it('propose answers 503 and never calls the model', async () => {
    const model = new FakeModelClient(() => final({}));
    const app = createApp({
      db: openDb(),
      data: makePlaceData(),
      sessionSecret: 'test-secret',
      agent: { model },
      weather: () => Promise.reject(new WeatherUnavailableError('no forecast: offline')),
    });
    const reg = await request(app)
      .post('/v1/auth/register')
      .send({ email: 'an@example.com', password: 'password-123', name: 'An' });
    const auth = `Bearer ${reg.body.token as string}`;
    const group = await request(app)
      .post('/v1/groups')
      .set('Authorization', auth)
      .send({ name: 'G', totalVnd: 1_000_000 });

    const res = await request(app)
      .post(`/v1/groups/${group.body.id as number}/agent/propose`)
      .set('Authorization', auth)
      .send({ date: '2026-12-12', start: '08:00', end: '20:00' });
    expect(res.status).toBe(503);
    expect(res.type).toBe('application/problem+json');
    expect(res.body.type).toMatch(/weather-unavailable$/);
    expect(model.callCount).toBe(0);
  });
});
