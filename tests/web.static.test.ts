// The built screens are served by the API on the same origin (task 2.6):
// files from the web folder, index.html for any other GET outside /v1, so a
// link like /join/<token> opens the app. The API paths are never shadowed.
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { makePlaceData } from './fixtures/placeData.js';

function webDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'atp-web-'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><div id="root"></div>');
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'assets', 'app.js'), 'console.log(1)');
  return dir;
}

describe('serving the screens', () => {
  const app = createApp({ data: makePlaceData(), webDir: webDir() });

  it('serves built files and index.html for app paths', async () => {
    const js = await request(app).get('/assets/app.js');
    expect(js.status).toBe(200);
    expect(js.text).toBe('console.log(1)');
    for (const path of ['/', '/groups/1', '/join/abc', '/drafts/xyz']) {
      const res = await request(app).get(path);
      expect(res.status, path).toBe(200);
      expect(res.type).toBe('text/html');
      expect(res.text).toContain('id="root"');
    }
  });

  it('never answers an API path with the page: an unknown /v1 path is a 404 problem', async () => {
    const res = await request(app).get('/v1/nothing-here');
    expect(res.status).toBe(404);
    expect(res.type).toBe('application/problem+json');
    expect((await request(app).get('/v1/places/f01')).body.place.id).toBe('f01');
  });

  it('sends basic security headers', async () => {
    const res = await request(app).get('/');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');
  });
});
