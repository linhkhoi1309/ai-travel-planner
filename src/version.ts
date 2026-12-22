// The commit this process runs, for GET /version and the page footer (PA#5
// criterion 1). Railway sets RAILWAY_GIT_COMMIT_SHA on a deploy from GitHub;
// locally the hash is read from .git without running git. Neither: "unknown".
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface Version {
  commit: string;
  startedAt: string;
}

const SHA = /^[0-9a-f]{40}$/;

function fromGit(root: string): string | null {
  const git = join(root, '.git');
  const headFile = join(git, 'HEAD');
  if (!existsSync(headFile)) return null;
  const head = readFileSync(headFile, 'utf8').trim();
  if (SHA.test(head)) return head;
  const ref = /^ref: (.+)$/.exec(head)?.[1];
  if (!ref) return null;
  const refFile = join(git, ref);
  if (existsSync(refFile)) {
    const sha = readFileSync(refFile, 'utf8').trim();
    return SHA.test(sha) ? sha : null;
  }
  const packed = join(git, 'packed-refs');
  if (!existsSync(packed)) return null;
  const line = readFileSync(packed, 'utf8')
    .split('\n')
    .find((l) => l.endsWith(` ${ref}`));
  const sha = line?.split(' ')[0];
  return sha && SHA.test(sha) ? sha : null;
}

export function resolveVersion(
  env: Record<string, string | undefined>,
  root: string,
  now = new Date(),
): Version {
  const fromEnv = env.RAILWAY_GIT_COMMIT_SHA?.trim();
  return {
    commit: fromEnv || fromGit(root) || 'unknown',
    startedAt: now.toISOString(),
  };
}
