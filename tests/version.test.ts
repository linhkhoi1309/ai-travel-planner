// GET /version: the commit the deployment runs (PA#5 criterion 1), also shown
// in the page footer. Railway sets RAILWAY_GIT_COMMIT_SHA; locally it is read
// from .git; without either it says "unknown", never a made-up hash.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { resolveVersion } from '../src/version.js';

const SHA = '0123456789abcdef0123456789abcdef01234567';

function repoWith(head: string, refs: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), 'atp-git-'));
  mkdirSync(join(dir, '.git', 'refs', 'heads'), { recursive: true });
  writeFileSync(join(dir, '.git', 'HEAD'), head);
  for (const [ref, sha] of Object.entries(refs)) writeFileSync(join(dir, '.git', ref), sha);
  return dir;
}

describe('GET /version', () => {
  it('answers the commit and start time it was given', async () => {
    const app = createApp({ version: { commit: SHA, startedAt: '2026-12-24T05:00:00.000Z' } });
    const res = await request(app).get('/version');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ commit: SHA, startedAt: '2026-12-24T05:00:00.000Z' });
  });
});

describe('resolveVersion', () => {
  const at = new Date('2026-12-24T05:00:00Z');

  it('prefers the host variable', () => {
    const v = resolveVersion({ RAILWAY_GIT_COMMIT_SHA: SHA }, repoWith('ref: refs/heads/x\n'), at);
    expect(v).toEqual({ commit: SHA, startedAt: at.toISOString() });
  });

  it('reads a branch ref from .git', () => {
    const dir = repoWith('ref: refs/heads/main\n', { 'refs/heads/main': `${SHA}\n` });
    expect(resolveVersion({}, dir, at).commit).toBe(SHA);
  });

  it('reads a detached HEAD', () => {
    expect(resolveVersion({}, repoWith(`${SHA}\n`), at).commit).toBe(SHA);
  });

  it('says unknown without a variable or a repository', () => {
    const empty = mkdtempSync(join(tmpdir(), 'atp-nogit-'));
    expect(resolveVersion({}, empty, at).commit).toBe('unknown');
  });
});
