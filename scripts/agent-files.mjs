// Decides whether a pull request needs the eval job (model credit, about
// $0.25 a run). It does when it changes a file the agent command uses: the
// import closure of src/cli/agent.ts, worked out from the code at this commit
// so a new import is never missed, plus the files read at runtime or that
// change what runs (FIXED), plus a package change that reaches a package the
// agent loads. When unsure, it answers run=true.
//   node scripts/agent-files.mjs --list               the agent's source files
//   node scripts/agent-files.mjs --packages           the packages it loads by name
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
// published eval and dev set, our own requests, the compiler settings and the
// workflow itself.
const FIXED = [
  'data/',
  'travel-eval/',
  'requests/',
  'published.sha256',
  'tsconfig.json',
  '.github/workflows/ci.yml',
  'scripts/agent-files.mjs',
];

// Count only where they touch a package the agent command loads (packagesDiffer);
// when that cannot be worked out, they count.
const PACKAGE_FILES = ['package.json', 'package-lock.json'];

// `npm run agent` is `node --import tsx …`: tsx loads the code, so it counts too.
const RUNNERS = ['tsx'];

const IMPORT = /(?:from|import)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g;
// A bare name (`zod`, `@anthropic-ai/sdk/resources`), never a relative path.
const PACKAGE_IMPORT = /(?:from|import)\s*\(?\s*['"]((?:@[\w.-]+\/)?\w[\w.-]*)(?:\/[^'"]*)?['"]/g;

/** The agent command's source files and the packages they import. */
function scan() {
  const seen = new Set();
  const packages = new Set(RUNNERS);
  const visit = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    const text = readFileSync(file, 'utf8');
    for (const [, name] of text.matchAll(PACKAGE_IMPORT)) {
      if (name !== 'node') packages.add(name); // node:fs and the like are built in
    }
    for (const [, spec] of text.matchAll(IMPORT)) {
      const raw = resolve(dirname(file), spec);
      const target = [raw.replace(/\.js$/, '.ts'), raw].find((p) => existsSync(p));
      // An import this cannot follow could hide an agent file: fail, so CI runs the eval.
      if (!target) throw new Error(`cannot resolve ${spec} in ${relative(ROOT, file)}`);
      visit(target);
    }
  };
  visit(join(ROOT, ENTRY));
  return {
    files: [...seen].map((f) => relative(ROOT, f).split(sep).join('/')).sort(),
    packages: [...packages].sort(),
  };
}

/** Every source file the agent command imports, directly or not, sorted. */
export const agentFiles = () => scan().files;

/** The packages the agent command loads by name, before their dependencies. */
export const agentPackages = () => scan().packages;

/**
 * Each package `roots` load in this lockfile (npm v2/v3 `packages`), with its
 * version and integrity: the roots, then their dependencies, resolved the way
 * Node does (nested node_modules first, then each folder up).
 */
function lockedClosure(lock, roots) {
  const packages = lock.packages;
  if (!packages || typeof packages !== 'object') throw new Error('no packages in the lockfile');
  const found = new Map();
  const locate = (from, name) => {
    for (let dir = from; ;) {
      const path = `${dir ? `${dir}/` : ''}node_modules/${name}`;
      if (packages[path]) return path;
      if (!dir) return null;
      const cut = dir.lastIndexOf('/node_modules/');
      dir = cut < 0 ? '' : dir.slice(0, cut);
    }
  };
  const visit = (from, name, optional) => {
    const path = locate(from, name);
    if (!path) {
      if (!optional) found.set(`${from} > ${name}`, 'missing');
      return;
    }
    if (found.has(path)) return;
    const p = packages[path];
    found.set(path, `${p.version} ${p.integrity ?? p.resolved ?? ''}`);
    for (const dep of Object.keys(p.dependencies ?? {})) visit(path, dep, false);
    for (const dep of Object.keys(p.peerDependencies ?? {})) visit(path, dep, true);
    for (const dep of Object.keys(p.optionalDependencies ?? {})) visit(path, dep, true);
  };
  for (const name of roots) visit('', name, true);
  return found;
}

const sameMap = (a, b) => a.size === b.size && [...a].every(([k, v]) => b.get(k) === v);

/**
 * Whether a package file differs in a way the agent command can feel. The
 * lockfile: any package the agent loads, with its dependencies. package.json:
 * anything but a dependency entry of another package (scripts, "type",
 * engines, overrides all count). Throws when it cannot tell.
 */
export function packagesDiffer(file, baseText, headText, roots) {
  if (baseText === null || headText === null) return true; // added or removed
  const base = JSON.parse(baseText);
  const head = JSON.parse(headText);
  if (file === 'package-lock.json') {
    return !sameMap(lockedClosure(base, roots), lockedClosure(head, roots));
  }
  const keep = new Set(roots);
  const strip = (pkg) => {
    const out = { ...pkg };
    for (const field of [
      'dependencies',
      'devDependencies',
      'optionalDependencies',
      'peerDependencies',
    ]) {
      if (!pkg[field]) continue;
      out[field] = Object.fromEntries(Object.entries(pkg[field]).filter(([n]) => keep.has(n)));
    }
    return JSON.stringify(out);
  };
  return strip(base) !== strip(head);
}

/**
 * run, and the changed files that make the eval necessary. `read` gives a
 * package file at the base and at the head (null if absent); without it, a
 * changed package file always counts.
 */
export function decide(changed, read) {
  const scanned = scan();
  const agent = new Set(scanned.files);
  const reasons = changed.filter((f) => {
    if (agent.has(f)) return true;
    if (FIXED.some((p) => f === p || (p.endsWith('/') && f.startsWith(p)))) return true;
    if (!PACKAGE_FILES.includes(f)) return false;
    if (!read) return true;
    try {
      return packagesDiffer(f, read.base(f), read.head(f), scanned.packages);
    } catch {
      return true; // cannot tell: run it
    }
  });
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
  } else if (flag === '--packages') {
    process.stdout.write(agentPackages().join('\n') + '\n');
  } else if (flag === '--changed') {
    report(decide(rest));
  } else if (flag === '--base' && rest[0]) {
    // --repo <dir>: diff another repository (the tests' scratch ones); the
    // agent's files still come from this one.
    const repo = rest[1] === '--repo' && rest[2] ? resolve(rest[2]) : ROOT;
    const git = (...args) =>
      execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    try {
      // --no-renames: a file moved out of data/ is listed by its old name too.
      // -z: names as they are, not quoted (git quotes non-ASCII names).
      const out = git('diff', '--name-only', '--no-renames', '-z', `${rest[0]}...HEAD`);
      // The same two sides as the diff: where the branch left the base, and HEAD.
      const fork = git('merge-base', rest[0], 'HEAD').trim();
      const show = (rev) => (file) => {
        try {
          return git('show', `${rev}:${file}`);
        } catch {
          return null; // not in that commit
        }
      };
      report(decide(out.split('\0').filter(Boolean), { base: show(fork), head: show('HEAD') }));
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
