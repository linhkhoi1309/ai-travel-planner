// Decides whether a pull request needs the eval job (model credit, about
// $0.25 a run). It does when it changes a file the agent command uses: the
// import closure of src/cli/agent.ts, worked out from the code at this commit
// so a new import is never missed, plus the files read at runtime or that
// change what runs (FIXED). When unsure, it answers run=true.
//   node scripts/agent-files.mjs --list               the agent's source files
//   node scripts/agent-files.mjs --changed <file>...  the decision as JSON
//   node scripts/agent-files.mjs --base <git ref>     diff against the ref; in CI,
//     also writes run=true|false to $GITHUB_OUTPUT and why to the job summary.
//     CI always passes origin/main, never a stacked PR's parent: retargeting a
//     PR to main starts no new run, so the answer must already be main's.
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ENTRY = 'src/cli/agent.ts';

// Read at runtime or decide what runs, without being imported: the data, the
// published eval and dev set, our own requests, dependencies, the compiler
// settings and the workflow itself.
const FIXED = [
  'data/',
  'travel-eval/',
  'requests/',
  'published.sha256',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  '.github/workflows/ci.yml',
  'scripts/agent-files.mjs',
];

const IMPORT = /(?:from|import)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g;

/** Every source file the agent command imports, directly or not, sorted. */
export function agentFiles() {
  const seen = new Set();
  const visit = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const [, spec] of readFileSync(file, 'utf8').matchAll(IMPORT)) {
      const raw = resolve(dirname(file), spec);
      const target = [raw.replace(/\.js$/, '.ts'), raw].find((p) => existsSync(p));
      // An import this cannot follow could hide an agent file: fail, so CI runs the eval.
      if (!target) throw new Error(`cannot resolve ${spec} in ${relative(ROOT, file)}`);
      visit(target);
    }
  };
  visit(join(ROOT, ENTRY));
  return [...seen].map((f) => relative(ROOT, f).split(sep).join('/')).sort();
}

/** run, and the changed files that make the eval necessary. */
export function decide(changed) {
  const agent = new Set(agentFiles());
  const reasons = changed.filter(
    (f) => agent.has(f) || FIXED.some((p) => f === p || (p.endsWith('/') && f.startsWith(p))),
  );
  return { run: reasons.length > 0, reasons };
}

function report(decision) {
  process.stdout.write(JSON.stringify(decision) + '\n');
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `run=${decision.run}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    const lines = decision.error
      ? [`Eval runs: the changed files could not be worked out (${decision.error}).`]
      : decision.run
        ? [
            'Eval runs: this change touches what the agent uses.',
            '',
            ...decision.reasons.map((f) => `- \`${f}\``),
          ]
        : ['Eval skipped: no file the agent uses changed.'];
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [flag, ...rest] = process.argv.slice(2);
  if (flag === '--list') {
    process.stdout.write(agentFiles().join('\n') + '\n');
  } else if (flag === '--changed') {
    report(decide(rest));
  } else if (flag === '--base' && rest[0]) {
    // --repo <dir>: diff another repository (the tests' scratch ones); the
    // agent's files still come from this one.
    const repo = rest[1] === '--repo' && rest[2] ? resolve(rest[2]) : ROOT;
    try {
      // --no-renames: a file moved out of data/ is listed by its old name too.
      // -z: names as they are, not quoted (git quotes non-ASCII names).
      const out = execFileSync(
        'git',
        ['diff', '--name-only', '--no-renames', '-z', `${rest[0]}...HEAD`],
        { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
      );
      report(decide(out.split('\0').filter(Boolean)));
    } catch (e) {
      report({
        run: true,
        reasons: [],
        error: e instanceof Error ? e.message.split('\n')[0] : String(e),
      });
    }
  } else {
    console.error('usage: agent-files.mjs --list | --changed <file>... | --base <git ref>');
    process.exit(2);
  }
}
