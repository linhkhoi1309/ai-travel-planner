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
      writeFileSync(join(dir, 'package.json'), JSON.stringify(PKG, null, 2));
      writeFileSync(join(dir, 'package-lock.json'), JSON.stringify(LOCK, null, 2));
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

    // Package files count only where they touch a package the agent command
    // loads: what its code imports, tsx (which runs it), and their dependencies.
    const editJson = (dir: string, file: string, edit: (j: Json) => void) => {
      const j = JSON.parse(readFileSync(join(dir, file), 'utf8')) as Json;
      edit(j);
      writeFileSync(join(dir, file), JSON.stringify(j, null, 2));
    };
    const bump = (lock: Json, path: string, version: string) => {
      lock.packages[path] = { ...lock.packages[path], version, integrity: `sha512-${version}` };
    };

    it('skips the eval when only a front-end package is added or bumped', () => {
      const out = decideIn(
        repoWith((d) => {
          editJson(d, 'package.json', (p) => {
            p.dependencies!.react = '^19.4.0';
            p.dependencies!.leaflet = '^1.9.4';
          });
          editJson(d, 'package-lock.json', (l) => {
            bump(l, 'node_modules/react', '19.4.0');
            l.packages['node_modules/leaflet'] = { version: '1.9.4', integrity: 'sha512-l' };
          });
        }),
      );
      expect(out).toEqual({ run: false, reasons: [] });
    });

    it("runs the eval when a dependency of the agent's SDK changes, even a nested one", () => {
      const out = decideIn(
        repoWith((d) =>
          editJson(d, 'package-lock.json', (l) =>
            bump(l, 'node_modules/@anthropic-ai/sdk/node_modules/json-schema-to-ts', '3.2.0'),
          ),
        ),
      );
      expect(out).toEqual({ run: true, reasons: ['package-lock.json'] });
    });

    it('runs the eval when zod or tsx changes', () => {
      const out = decideIn(
        repoWith((d) => {
          editJson(d, 'package.json', (p) => (p.dependencies!.zod = '^4.2.0'));
          editJson(d, 'package-lock.json', (l) => {
            bump(l, 'node_modules/zod', '4.2.0');
            bump(l, 'node_modules/esbuild', '0.26.0'); // tsx's dependency
          });
        }),
      );
      expect(out).toEqual({ run: true, reasons: ['package-lock.json', 'package.json'] });
    });

    it('runs the eval when package.json changes outside the dependency lists', () => {
      const out = decideIn(
        repoWith((d) =>
          editJson(d, 'package.json', (p) => (p.scripts!.agent = 'node --import tsx other.ts')),
        ),
      );
      expect(out).toEqual({ run: true, reasons: ['package.json'] });
    });

    it('runs the eval when a package file cannot be read', () => {
      const out = decideIn(repoWith((d) => writeFileSync(join(d, 'package-lock.json'), '{')));
      expect(out).toEqual({ run: true, reasons: ['package-lock.json'] });
    });
  });

  it("lists the agent's packages: its imports, tsx, and nothing of the screens", () => {
    const packages = run('--packages').trim().split('\n');
    expect(packages).toEqual(expect.arrayContaining(['@anthropic-ai/sdk', 'zod', 'tsx']));
    expect(packages).not.toContain('react');
    expect(packages).not.toContain('express');
  });

  it('skips the eval on a draft pull request, and runs it when marked ready', () => {
    const ci = readFileSync(
      fileURLToPath(new URL('../.github/workflows/ci.yml', import.meta.url)),
      'utf8',
    );
    expect(ci).toMatch(/types:\s*\[[^\]]*ready_for_review[^\]]*\]/);
    expect(ci).toContain('!github.event.pull_request.draft');
  });

  it('EVAL_ENABLED=false skips the eval on pull requests only, and says so in the run', () => {
    const ci = readFileSync(
      fileURLToPath(new URL('../.github/workflows/ci.yml', import.meta.url)),
      'utf8',
    );
    const evalIf = /\n {2}eval:\n {4}if: >-\n([\s\S]*?)\n {4}needs:/.exec(ci)?.[1] ?? '';
    // The switch sits inside the pull-request clause; tags and manual runs stay outside it.
    const prClause = /\(github\.event_name == 'pull_request'[^()]*\)/.exec(evalIf)?.[0] ?? '';
    expect(prClause).toContain("vars.EVAL_ENABLED != 'false'");
    expect(evalIf).toContain("github.event_name == 'workflow_dispatch' ||");
    expect(evalIf).toContain("startsWith(github.ref, 'refs/tags/') ||");
    expect(evalIf.replace(prClause, '')).not.toContain('EVAL_ENABLED');
    // Visible on the pull request: a warning annotation and a line in the job summary.
    expect(ci).toMatch(/if: \$\{\{ vars\.EVAL_ENABLED == 'false' \}\}[\s\S]*?::warning/);
  });
});

interface Json {
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  packages: Record<string, Record<string, unknown>>;
}

// A small package.json and lockfile in the shape npm writes (lockfile v3).
const PKG = {
  name: 'scratch',
  type: 'module',
  scripts: { agent: 'node --import tsx src/cli/agent.ts' },
  dependencies: { '@anthropic-ai/sdk': '^1.17.0', react: '^19.3.1', zod: '^4.1.0' },
  devDependencies: { tsx: '^4.23.0' },
};
const LOCK = {
  name: 'scratch',
  lockfileVersion: 3,
  requires: true,
  packages: {
    '': { name: 'scratch', dependencies: PKG.dependencies, devDependencies: PKG.devDependencies },
    'node_modules/@anthropic-ai/sdk': {
      version: '1.17.0',
      integrity: 'sha512-a',
      dependencies: { 'json-schema-to-ts': '^3.1.0' },
      peerDependencies: { zod: '^4' },
    },
    'node_modules/@anthropic-ai/sdk/node_modules/json-schema-to-ts': {
      version: '3.1.0',
      integrity: 'sha512-j',
    },
    'node_modules/react': { version: '19.3.1', integrity: 'sha512-r' },
    'node_modules/zod': { version: '4.1.0', integrity: 'sha512-z' },
    'node_modules/tsx': {
      version: '4.23.0',
      integrity: 'sha512-t',
      dev: true,
      dependencies: { esbuild: '~0.25.0' },
    },
    'node_modules/esbuild': {
      version: '0.25.0',
      integrity: 'sha512-e',
      dev: true,
      optionalDependencies: { '@esbuild/linux-x64': '0.25.0' },
    },
  },
};
