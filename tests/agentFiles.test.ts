// scripts/agent-files.mjs decides whether CI runs the eval (model credit).
// It must run it for anything the agent uses, skip it for the rest, and run
// it whenever it cannot tell.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SCRIPT = fileURLToPath(new URL('../scripts/agent-files.mjs', import.meta.url));

const run = (...args: string[]) =>
  execFileSync(process.execPath, [SCRIPT, ...args], {
    encoding: 'utf8',
    env: { ...process.env, GITHUB_OUTPUT: '', GITHUB_STEP_SUMMARY: '' },
  });

const decide = (...files: string[]) =>
  JSON.parse(run('--changed', ...files)) as { run: boolean; reasons: string[]; error?: string };

describe('agent-files', () => {
  it('lists the import closure of the agent command, and nothing of the web server', () => {
    const files = run('--list').trim().split('\n');
    expect(files).toEqual(
      expect.arrayContaining([
        'src/cli/agent.ts',
        'src/agent/loop.ts',
        'src/agent/prompts.ts',
        'src/agent/tools/index.ts',
        'src/validator/rules.ts',
        'src/data/load.ts',
      ]),
    );
    expect(files).not.toContain('src/app.ts');
    expect(files.some((f) => f.startsWith('src/routes/') || f.startsWith('web/'))).toBe(false);
  });

  it('skips the eval for screens, routes, docs and tests', () => {
    expect(
      decide(
        'web/src/App.tsx',
        'src/routes/groups.ts',
        'src/db.ts',
        'docs/PLAN.md',
        'tests/x.test.ts',
      ),
    ).toEqual({ run: false, reasons: [] });
    expect(decide()).toEqual({ run: false, reasons: [] });
  });

  it('runs the eval for an agent or validator file, and names it', () => {
    expect(decide('web/src/App.tsx', 'src/validator/rules.ts')).toEqual({
      run: true,
      reasons: ['src/validator/rules.ts'],
    });
    expect(decide('src/agent/prompts.ts').run).toBe(true);
  });

  it('runs the eval for data, the eval files, our requests, dependencies and the workflow', () => {
    for (const f of [
      'data/places.json',
      'travel-eval/eval.mjs',
      'requests/own.jsonl',
      'published.sha256',
      'package.json',
      'package-lock.json',
      'tsconfig.json',
      '.github/workflows/ci.yml',
      'scripts/agent-files.mjs',
    ]) {
      expect(decide(f), f).toEqual({ run: true, reasons: [f] });
    }
    // A prefix match is by folder, not by name.
    expect(decide('database.md', 'requests-notes.md').run).toBe(false);
  });

  it('runs the eval when the diff cannot be worked out', () => {
    const out = JSON.parse(run('--base', 'no-such-ref-0123456789')) as {
      run: boolean;
      error?: string;
    };
    expect(out.run).toBe(true);
    expect(out.error).toBeTruthy();
  });

  it('compares a pull request with main, not with the branch it is stacked on', () => {
    // A stacked PR retargeted to main gets no new run, so its answer must already be main's.
    const ci = readFileSync(
      fileURLToPath(new URL('../.github/workflows/ci.yml', import.meta.url)),
      'utf8',
    );
    expect(ci).toContain('node scripts/agent-files.mjs --base origin/main');
    expect(ci).not.toContain('github.base_ref');
  });

  describe('--base on a real diff', () => {
    // A scratch repository: one commit with a data file, then the change under test.
    const repoWith = (change: (dir: string) => void) => {
      const dir = mkdtempSync(join(tmpdir(), 'agent-files-'));
      const git = (...args: string[]) =>
        execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], {
          cwd: dir,
          encoding: 'utf8',
        });
      git('init', '-q');
      mkdirSync(join(dir, 'data'));
      writeFileSync(join(dir, 'data/menu_items.json'), '[]\n');
      git('add', '.');
      git('commit', '-q', '-m', 'base');
      git('tag', 'base');
      change(dir);
      git('add', '-A');
      git('commit', '-q', '-m', 'change');
      return dir;
    };
    const decideIn = (dir: string) => {
      try {
        return JSON.parse(run('--base', 'base', '--repo', dir)) as {
          run: boolean;
          reasons: string[];
        };
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    };
    const move = (dir: string, from: string, to: string) => {
      mkdirSync(dirname(join(dir, to)), { recursive: true });
      writeFileSync(join(dir, to), readFileSync(join(dir, from)));
      rmSync(join(dir, from));
    };

    it('runs the eval when a data file is moved out (a rename lists both names)', () => {
      const out = decideIn(
        repoWith((d) => move(d, 'data/menu_items.json', 'docs/x/menu_items.json')),
      );
      expect(out).toEqual({ run: true, reasons: ['data/menu_items.json'] });
    });

    it('runs the eval for a new data file with a non-ASCII name, named as it is', () => {
      const out = decideIn(repoWith((d) => writeFileSync(join(d, 'data/đ.json'), '{}\n')));
      expect(out).toEqual({ run: true, reasons: ['data/đ.json'] });
    });

    it('skips the eval when only a file outside what the agent uses changes', () => {
      const out = decideIn(repoWith((d) => writeFileSync(join(d, 'notes.md'), 'hi\n')));
      expect(out).toEqual({ run: false, reasons: [] });
    });
  });
});
