# AI-LOG.md

Team: Luong Linh Khoi (23127396), Nguyen Hoang Gia Bao (23127157).
One entry per task where an assistant did part of the work.

```md
## <YYYY-MM-DD> — <what you were working on>

Tool: <Claude Code / Copilot / Cursor / something else / none>
Asked for: <the task you gave it, in one sentence>
Kept: <what you took as it came>
Changed: <what you rewrote, and why>
Rejected: <what you threw away, and why>
```

## 2026-11-18 — PA#2 plan from the rubric and brief

Tool: Claude Code (Claude Opus 5.5).
Asked for: a plan for PA#2 from the rubric, the brief and the self-assessment template, then a task split for two people.
Kept: the phase order (protection on before feature work) and the endpoint choice, `PUT /groups/{groupId}/members/{userId}/spending-cap`.
Changed: the first draft listed Bao under Khoi's student ID; we corrected both IDs before they reached the zip name.
Rejected: nothing.

## 2026-11-18 — Day 1 scaffold (Khoi)

Tool: Claude Code (Claude Opus 5.5).
Asked for: the repo scaffold: `.gitignore` as the first commit, TypeScript, Express 5, ESLint, Prettier, Vitest + Supertest, and one health test.
Kept: the configs and the four npm scripts `lint`, `format:check`, `typecheck`, `test`.
Changed: the assistant first "verified" the checks with `npm run x | tail; echo $?`, which prints the exit code of `tail`, so it always said 0. We re-ran each check on deliberately broken code without the pipe: lint 1, format 1, typecheck 2, test 1. A check that cannot fail proves nothing.
Changed: git warned that LF would become CRLF on Windows, which would make `prettier --check` disagree between our laptops and Linux CI. Added `.gitattributes` with `eol=lf`.
Rejected: `npm audit fix` (it crashed with an npm internal error). Production dependencies show 0 vulnerabilities; the 11 high findings are in dev-only test tooling (vite via vitest). Re-check after the next vitest release.

## 2026-11-18 — Day 2: CI and branch protection (Khoi)

Tool: Claude Code (Claude Opus 5.5).
Asked for: a GitHub Actions workflow that runs the four README commands, branch protection on `main`, and proof that CI can fail.
Kept: one job `checks` with lint, format check, type check and tests as separate steps (no `|| true`, no `continue-on-error`); protection that requires a PR, 1 approval and the `checks` status, with admins included and force pushes off.
Changed: the first workflow used `actions/checkout@v4` and `actions/setup-node@v4`. The first green run carried a warning that both target the deprecated Node 20 runtime; bumped both to v7 (commit "ci: bump checkout and setup-node to v7").
Changed: tested protection instead of trusting the settings page: a direct `git push origin main` was rejected ("protected branch hook declined"), and PR #1 with a deliberate unused variable went red on the Lint step and showed `BLOCKED`. PR #1 was closed, not merged.
Rejected: the `gh` CLI suggested `gh pr merge --admin` to get past the block. We never bypass the gate; admins are included in the protection rule.

## 2026-11-18 — CLAUDE.md, permissions, `.env.example` (Bao)

Tool: Claude Code (Claude Opus 5.5).
Asked for: a `CLAUDE.md` with Stack / Commands / Conventions / Never, the three permission tiers mirrored in `.claude/settings.json`, and `.env.example` (PRs #5, #6).
Kept: the four sections, the product-specific Never list, and the allow / ask / deny tiers.
Changed: the first `settings.json` had `Bash(gh pr merge * --admin:*)`, which mixes the `:*` prefix form with a mid-pattern `*`; rewrote it as one `Bash(gh pr merge*--admin*)` rule.
Changed: `npm run format:check` failed on my laptop but not in CI, because the course files (rubric, brief, IA#3 `CONTRACT.md`) sit untracked in the repo folder and Prettier checks them. They must not be committed, so they are excluded locally in `.git/info/exclude`; that does not stop Prettier, so they have to live outside the repo folder for a local run to match CI.
Changed (by hand): Bao rewrote `CLAUDE.md` starting from the rules file Bao wrote for IA#2. That file was about a different project (SQLite migration, worktrees, `MIGRATION.md`), so those parts were dropped. We kept its working rules (log every assisted task, end each answer with next steps), the Windows path-with-spaces advice, and added the brief's fixed rules to Never (PR #5, commit d247e1c).
Rejected: committing the IA#2 `CLAUDE.md` as it was. An assistant rules file for another project would mislead the assistant here.

## 2026-11-18 — spending-cap contract and endpoint (Bao)

Tool: Claude Code (Claude Opus 5.5).
Asked for: `docs/contract/spending-cap.md` with the IA#3 sections (PR #7), then the endpoint implemented from it (PR #8).
Kept: the order of checks (auth, group, member, ownership, media type, JSON, fields, group total), the `needs-revalidation` rule for saved plans, and the seed in Appendix A.
Changed: the plan named the 404 slug `not-a-member`; the contract uses `group-not-found` because "not a member" already tells an outsider the group exists.
Changed: the first contract said problem responses carry exactly `Content-Type: application/problem+json`, but Express adds `; charset=utf-8`. A smoke run caught it; the contract was clarified in its own commit with a changelog line (no behaviour change).
Changed: with `express.json()` in front, a bad body for someone else's cap got `400 invalid-json` before the `403`. The route now reads the body as text and parses it at step 6, as the contract orders.
Rejected: having the assistant write the contract tests too. Khoi writes them from the contract alone (task 6.2), which is the real test of whether a stranger could build a client from it.

## 2026-11-18 — gitleaks secret scan in CI (Khoi, task 3.5)

Tool: Claude Code (Claude Opus 5.5).
Asked for: a secret-scan step in CI.
Kept: running the gitleaks CLI (8.30.1, pinned, SHA-256 checked) over the whole history as a step in the required `checks` job, with `fetch-depth: 0` on checkout. A separate job would not block merges until it was added to branch protection.
Changed: checked that the step can fail before trusting it: a local scan of the repo found no leaks (exit 0, 17 commits), and a scan of a scratch folder outside the repo with a fake AWS key exited 1. The exit codes were read with `PIPESTATUS`, not through `| tail` (see the scaffold entry).
Rejected: `gitleaks/gitleaks-action`. It only scans the commits in the event, so a tag push scans nothing, and it needs write access to comment on PRs. The plain CLI scans everything with read-only permissions.

## 2026-11-23 — answering Khoi's review of the contract (Bao)

Tool: Claude Code (Claude Opus 5.5).
Asked for: answer the ten questions in Khoi's review of PR #7 in the contract itself, one commit and one changelog line per item, then bring the endpoint in PR #8 in line.
Kept: the answers to items 1–7, 9 and 10 as the assistant drafted them, each citing the RFC it follows (RFC 9110 for the `Authorization` and `Content-Type` rules and for `405` with `Allow: PUT`, RFC 8259 for UTF-8 only).
Changed: item 8 (`WWW-Authenticate`). Khoi proposed asserting only "starts with `Bearer`". We fixed the value to exactly `Bearer` in v1, so a test can compare it whole, and wrote down that clients read only the scheme, so adding RFC 6750 parameters later stays an additive change.
Changed: while updating PR #8 the assistant found that `express.text()` in front of the route ran before step 1: it silently decoded a `latin1` body, and an unknown charset or a body over 100 kB threw into the error handler as a `500`, before the auth check. The route now reads raw bytes with a 10240-byte limit, keeps a read error until step 6, and decodes strict UTF-8 (commit a3afc07). Checked by hand: a 200 kB body for another member's cap still gets `403`, and with no token `401`.
Changed: commits 00bcaf2, 3b99e5e (contract) and a3afc07 (endpoint) were written with the assistant but have no `Co-Authored-By` line, because Bao first asked it to leave this session out of the log. We changed our minds the same day; this entry is the record.
Rejected: keeping the assistant's ad-hoc Supertest probe in `tests/`. It was a throwaway check, deleted after the run; the contract tests are Khoi's to write from the contract alone (task 6.2).

## 2026-11-23 — fresh clone, CLAUDE.md, self-assessment draft (Bao)

Tool: Claude Code (Claude Opus 5.5).
Asked for: the fresh-clone test (8.1), a CLAUDE.md line from something that went wrong this week (8.2), and a first `SELF_ASSESSMENT_REPORT.md` (9.2).
Kept: the fresh-clone run. `main` at cd84c6c, cloned into a new folder, `npm ci` and the four README commands each run bare, all exit 0; `npm run dev` answers `/health`.
Changed: criteria 2, 4 and 6 depend on work that is not merged yet (3.3/3.4, PR #4, 6.2, 6.3/6.4). The draft gives each of those claims its condition and the lower score if the work does not land, so the total can be corrected before the zip is named.
Rejected: fixing the README during the fresh-clone test. It is enough for the checks, but it still lacks `cp .env.example .env` and the "Model and spending cap" section; that is task 3.4 (Khoi), and the cap amount waits for 3.3.

## 2026-11-23 — spending-cap contract tests (Khoi, task 6.2)

Tool: Claude Code (Claude Opus 5.5).
Asked for: contract tests written from `docs/contract/spending-cap.md` alone, one per contract sentence, each refusal followed by a check that the state did not change (session 7, Demo 3).
Kept: 106 tests in `tests/spendingCap.contract.test.ts`, every problem `type`/`title`/`status` from section 2, the check order of 4.1, and the Appendix A seed tables. A refusal is shown to change nothing by repeating the owner's last PUT: by the idempotency rule it must return the identical body, and a faked clock moves forward between requests, so a changed cap cannot hide inside one millisecond.
Changed: proved the tests can fail before trusting the green run against PR #8. In a throwaway copy of the PR #8 code, ten deliberate breaks (ownership skipped, 403 instead of 404 for a non-member, cap stored before the 422 check, `updatedAt` moved on a repeat, `>=` for plan cost, 405 after auth, charset unchecked, body parsed before the 403, multiple-of-1000 dropped, `>=` for the group total) each turned at least one test red. The first try at one break was a `sed` that broke the file, so "exit 1" there proved nothing; it was redone and caught by 2 tests.
Changed: the assistant checked lint as `npm run lint | tail; echo $?`, the exact mistake from the Day 1 entry, so `lint=0` was `tail`'s code. Re-ran every check bare: lint 0, format 0, typecheck 0.
Rejected: tests for plan statuses that are not listed in `affectedPlans` (e.g. Appendix A: plan 2 stays `needs-revalidation`), and for the `500 internal` problem. Neither is observable over HTTP yet; the plan statuses wait for the store view requested in the PR #7 review.

## 2026-11-23 — deliberate contract break and fix (Bao, tasks 6.3–6.5)

Tool: Claude Code (Claude Opus 5.5).
Asked for: the deliberate break on branch `break/ownership` (only `src/`, the route skips the ownership check), a PR titled "Deliberate contract break: skip ownership check", then the fix as a separate commit on the same PR without touching `tests/` (PR #13).
Kept: the break commit ad4d740 deletes step 4 of contract 4.1, so user 1 changing user 2's cap gets 200 instead of `403 not-your-cap`. CI was red in the Tests step only (lint, format and typecheck green), with 5 of 107 tests failing, the 5 Khoi's PR #12 predicted for this break; merge was BLOCKED. Red runs 45114456886 and 45114641521. The fix commit b0109ba puts the 5 lines back; `src/` then matches `main` byte for byte, 107/107 pass, green run 45115019713.
Changed: Khoi merged PR #4 while the first run was going, so the PR showed BEHIND. The assistant merged `main` into the branch instead of rebasing (no rewritten history), and the merge commit was red again because the break was then the only difference from `main`.
Changed: the assistant paused after the red runs instead of pushing the fix at once, so Bao could screenshot the blocked merge first; the fix would have turned CI green within a minute and left no blocked state to capture.
Changed: locally `npm run format:check` fails on `.claude/settings.local.json`, an ignored per-user file CI never sees. The assistant checked `src` and `tests` with Prettier directly and let CI's full format step confirm the rest.
Rejected: touching `tests/` in either commit, and updating the `docs/PLAN.md` status table here. Open PR #11 rewrites that table, so the 6.3/6.4 rows go in #11 to avoid two PRs conflicting on it.

## 2026-11-23 — model, spending cap and README (Khoi, tasks 3.3, 3.4)

Tool: Claude Code (Claude Opus 5.5), with Claude in Chrome to read the Anthropic Console and set its spend limit.
Asked for: set a spend limit on the model API key (3.3, taken over from Bao) and write the README section on the model and the cap (3.4).
Kept: Claude Sonnet 5.5 as the model, and a $5 cap. The brief (section 5) leaves the provider to the team; we compared a Gemini free tier and kept Claude.
Changed: before any credit was bought, the Console showed no spend-limit setting (checked Workspaces, Rate limits, Billing and Usage; only token rate limits), so the first README draft named the prepaid balance as the cap. After Khoi bought $5 of credit (auto-reload off), a "Spend limits" page appeared with an organization monthly limit of $500 by default. With Khoi's go-ahead, the assistant set it to $5 in the Console and read it back ("Spend limit saved"; the Default workspace inherits it). The README now names both guards. Khoi entered the payment details and confirmed the purchase; the assistant did not handle the payment or the key.
Rejected: the assistant's first README line, "the model client is mocked". There is no model client in PA#2, so the line described code that does not exist; it now says tests will mock the client once it exists.

## 2026-11-23 — PA2.md (Khoi, task 9.1)

Tool: Claude Code (Claude Opus 5.5).
Asked for: `PA2.md` with the six links the rubric names.
Kept: one table, one row per rubric link, each pointing at a PR, a commit or a CI run read back with `gh run view`.
Changed: the blocked PR is #13, not #1. PR #1 was closed and never turned green, so it cannot be "the PR that turned green"; #13 has both the red runs and the commit that greened it. PR #1 stays as earlier proof that CI can fail.
Rejected: a guessed tag-run link. The `pa2` tag does not exist yet; the row says so and is filled in at task 9.4.

## 2026-11-23 — self-assessment after Khoi's review of PR #11 (Bao)

Tool: Claude Code (Claude Opus 5.5).
Asked for: Khoi's five review points on PR #11: evidence links instead of task numbers, claims against the bands, today's real gaps, the template headings, and `main` merged in.
Kept: Khoi's suggested claims (total 91 → 95) and his evidence, after checking each one: run 45115877930 scanned 40 commits with no leaks, `git log --first-parent main` has only PR merges since protection, and a PUT with `Content-Encoding: br-unknown` against `npm run dev` returned `500 internal` (a plain PUT returned 200).
Changed: `main`'s status table was older than the review assumed (no 3.5 or 6.2–6.5 rows, 3.3 still Todo), so "take main's rows" was not enough. The merge builds one table from `main`, PR #14's 3.3/3.4 rows and the merged PRs.
Rejected: trimming `CLAUDE.md` to the four sections in this PR. Editing it needs Bao's go-ahead, and the Permissions section is criterion 2's evidence; the gap is named under "What we did not manage" and row 1 stays 14.

## 2026-11-23 — final fresh clone and self-assessment cleanup (Khoi)

Tool: Claude Code (Claude Opus 5.5).
Asked for: re-run the fresh-clone test on the final `main`, then remove the "Before we submit" checklist from `SELF_ASSESSMENT_REPORT.md`.
Kept: the run. The public repo cloned at bb5861e into a new folder, Node 22.17.1: `npm ci`, `cp .env.example .env`, then lint, format check, type check and tests, each run bare: all exit 0, 107 tests passed. The server answered `/health` with 200, and a PUT of user 1's cap returned 200 with plan 1 flagged.
Changed: the server was started with `tsx src/server.ts`, the command behind `npm run dev` without watch mode, so it could be stopped cleanly after the check.
Rejected: nothing.

## 2026-11-23 — npm audit in CI (Khoi)

Tool: Claude Code (Claude Opus 5.5).
Asked for: the `npm audit` step session 7 suggests, before the `pa2` tag.
Kept: `npm audit --omit=dev --audit-level=high` as its own step after `npm ci`, and the same command in the README table, so CI and README still list the same commands. It passed locally before the PR (0 vulnerabilities, with and without dev dependencies).
Changed: scoped it to what ships (`--omit=dev`) and to high and critical findings. The audit reads a live advisory database, so a new advisory in a test library two days before the deadline could otherwise turn CI red with no change from us; the Day 1 entry already saw 11 high findings in dev tooling.
Rejected: `CODEOWNERS`. With two members it would only repeat the existing one-approval rule, and it would need a new protection setting and a new screenshot. The self-assessment now gives that reason.

## 2026-11-23 — pa2 tag and its CI run (Khoi, task 9.4)

Tool: Claude Code (Claude Opus 5.5).
Asked for: tag the submitted commit `pa2`, push it, and put the tag's CI run in `PA2.md`.
Kept: an annotated tag on `8280aa0` (`main` after PR #17). Its run 45120832451 was green: gitleaks 44 commits with no leaks, dependency audit, lint, format check, type check, 107 tests.
Changed: the link can only be written after the tag exists, so the tag moves once, to the merge of this PR, as the plan says (task 9.4). `PA2.md` names the run by its commit, so the earlier run is not mistaken for the run on the final tag. Moving the tag force-pushes the tag only; `main` is never force-pushed.
Rejected: nothing.

## 2026-12-07 — PA#3 plan and setup (Khoi, task 0.3)

Tool: Claude Code (Claude Opus 5.5).
Asked for: the PA#3 plan (`docs/PLAN.md`, PR #19), then the setup PR: the shared data in `data/`, `zod` and `@anthropic-ai/sdk`, the switch to Haiku 4.5, the new `.env.example` variables, and the rubric's traps in the `CLAUDE.md` Never list.
Kept: the data copied from the published `atp-data-export` zip, with each file's sha256 in README matching the zip's. Haiku 4.5 (`claude-haiku-4-5-20251001`) instead of Sonnet 5.5, so the $5 cap covers development, the deployment and the committed run. Railway Hobby with a volume for SQLite, because Render's free tier sleeps after 15 minutes and has no persistent disk, and the PA#4 red team attacks this deployment.
Changed: the repo's `* text=auto eol=lf` rule (added in PA#2 for Prettier) would let git rewrite line endings in published files, which breaks the "byte for byte" check on `eval.mjs` and the data. `data/**` and `eval/**` are now `-text` and skipped by Prettier. The assistant first reported the data files as CRLF from `grep -c $'\r'`; `od -c` and `git ls-files --eol` showed they are LF, so the `.gitattributes` comment no longer claims CRLF.
Rejected: waiting for `travel-eval/` before starting. Only the agent command's formats and the committed run depend on it; the plan marks those two tasks.

## 2026-12-07 — agent interface: schemas and stubs (Khoi, task 0.4)

Tool: Claude Code (Claude Opus 5.5).
Asked for: the interface between Khoi's and Bao's parts: zod schemas for the model's proposal and schedule, the data types, the plan context, and stubs of `computeCost` and `validatePlan`.
Kept: the schema tests committed first (red), then the schemas. Members appear only as `member_1…n` in the schemas, so a name in a score is refused. The rule ids `V1_EXISTS`…`V5_RAIN` with one sentence each, for the 422 responses.
Changed: the model-output schemas drop unknown keys instead of refusing them (`.strict()`). A test checks that a `total_vnd` or `cost_vnd` from the model disappears after parsing, so a model total can never be used; refusing it would only cost a repair round. Tool _inputs_ will stay `.strict()` (task 2.2), where an unknown key like `userId` must be refused.
Rejected: stubs that return `{ ok: true }` so Bao's Save route could be wired early. A stub that passes everything could ship by mistake; both stubs throw until tasks 1.3 and 1.4.

## 2026-12-07 — compute_cost (Khoi, task 1.3)

Tool: Claude Code (Claude Opus 5.5).
Asked for: `computeCost`, tests first, plus a small fixture data set the validator tests can reuse.
Kept: the 14 tests committed first (all red), then the code, with no test changed. The fixture (`tests/fixtures/placeData.ts`) has a place with a ticket that is also a menu item, a midday break, a bar open until 26:00, an outdoor park and a place closed on Monday, so the validator tests in task 1.4 can use the same data.
Changed: the interface comment from task 0.4 said a member's limit is the lowest of "their amount, their own cap and the lowest cap in the group". A member's own cap can never be below the group's lowest cap, so the comment now says what the code does: the lower of their amount and the lowest cap.
Rejected: skipping an unknown item and adding up the rest. That would make the plan come in low (the brief's "old menu price" failure: over budget in the middle of the trip). `computeCost` throws a `CostError` naming the item instead; the validator reports it as `V1_EXISTS`.

## 2026-12-07 — the validator, V1–V5 (Khoi, task 1.4)

Tool: Claude Code (Claude Opus 5.5).
Asked for: `validatePlan` with the five rules of brief section 3, all rule tests in one commit before the code.
Kept: 33 tests committed first (f578644, all red), then the code, with no test changed. The opening-hours logic lives in `src/data/hours.ts` so search ("open at", task 1.1) and V2 read hours the same way. A stop must fit inside **one** period, so a stop from 10:30 to 14:30 at a place open 06:00–11:00 and 14:00–20:00 is refused even though both ends are inside opening hours. A close past 24:00 also covers the next morning (Saturday 17:00–26:00 covers Sunday 01:00). The fixed forecast `tests/fixtures/weather.fixed.json` proves V5 without the live forecast, as the rubric asks.
Changed: the check of V4 is skipped when V1 fails. `computeCost` throws on an unknown item, so running V4 anyway would turn a `V1_EXISTS` violation into a crash of the whole validation; a test checks that an invented item gives a violation, not an exception.
Rejected: stopping at the first violation. The agent repairs at most twice, so it needs every violation at once. Also rejected: the assistant's first check of the real data hung, because a stray `cat > "$TMPDIR/…"` with `TMPDIR` unset waited on input; it was stopped and re-run without it.

## 2026-12-08 — the seven tools (Khoi, task 2.2)

Tool: Claude Code (Claude Opus 5.5).
Asked for: the seven agent tools, tests first: each refuses `userId`/`groupId` in its arguments, `get_profile` returns `member_n` only, `search_places` never returns an incomplete place.
Kept: 61 tests committed first (3b63373, all red), then the code, with no test changed. Every input is a zod `strictObject`, so `userId`, `groupId`, a `total_vnd` or a `members` list from the model is refused by name, and the JSON Schema sent to the model has `additionalProperties: false`. The user, the group, the members and their budgets come only from `ToolContext`, which the backend builds from the session. Names, emails and user ids stay in that context; `get_profile`, `compute_cost` and `validate_plan` only ever see `member_1…n`. A bad call comes back as a tool error, never an exception, so the loop (task 2.3) can count it toward the 12.
Changed: the assistant's first draft of the "drops incomplete places" test gave all three incomplete places no menu, so the test would have passed with only the menu check; the places missing hours or a ticket price now have menu items, so each is dropped for its own reason. `get_travel_time` takes one object (`from_id` + `to_id`, or `ids`) with a refinement instead of a union of two objects, because the tool API expects an object at the top of each input schema.
Rejected: writing the place filters inside `search_places`. That is Bao's search (task 1.1); the tool calls the search from the context and only drops incomplete places and caps the result at 20, so search and the agent cannot disagree on "open at".

## 2026-12-08 — the agent loop and its limits (Khoi, task 2.3)

Tool: Claude Code (Claude Opus 5.5).
Asked for: the agent loop, limit tests first with a fake model and a fake clock: 12 tool calls, 90 seconds, 2 repair rounds, pinned in, removed out, a schema failure counting as a repair, and no name or email in the prompt.
Kept: 25 tests committed first (a04d482, red), then the code. The limits are constants checked in `src/agent/loop.ts`, not words in the prompt: the call count before each tool runs, an `AbortSignal` for the time left on every model call, and the repair count before each repair message. Phase A and phase B share one budget, and the time the user spends confirming is not counted. On a limit the loop returns the draft with the fewest problems and `limitReached`, and it stays a draft until Save runs the validator. Removed places are dropped by code instead of trusting the model; a missing pinned place is sent back as a repair. The model's `total_vnd` is stripped by the schema, and the cost comes from `computeCost`.
Changed: every test passed on the first run, which by itself proves nothing, so each limit was broken on purpose (13 calls allowed, 3 repairs allowed, no abort, no time check after a model call, removed places kept, time not shared between phases) and each break failed at least one test; the file was then restored. `tsc` refused the test file because the `PROPOSAL` fixture's `slot` was inferred as `string`; it was fixed in its own test-only commit (06b06f3) by typing the fixture as `Proposal`, with no assertion changed.
Rejected: enforcing 90 seconds only by checking the clock between calls. A model call that hangs would run past the limit, so each call is aborted at the deadline, and a test with a model that never answers checks it.

## 2026-12-08 — review and merge of PRs #19–#25, #28 and #30–#33 (Bao)

Tool: Claude Code (Claude Opus 5.5).
Asked for: review Khoi's PA#3 stack (plan, setup, interface, `compute_cost`, validator, tools), then the agent loop (#25), the Anthropic client (#28), and the cost, Haiku 5.5, live forecast and PA3.md stack (#30–#33), and merge them.
Kept: one review per PR, after the four checks ran bare on the top of the stack (227 tests) and the sha256 of each file in `data/` matched the README table. Each PR was brought up to date with `main` by a merge (`gh pr update-branch`), never a rebase, and merged with a merge commit, so the tests-first commits stay in the history (criterion 6).
Changed: merging #20 with `--delete-branch` deleted the base branch of #21, and GitHub closed #21 instead of retargeting it. The branch was recreated at the same commit, #21 reopened and pointed at `main`, and the rest of the stack was merged with each base retargeted by hand before its base branch was touched. Review note left on #21: the schedule's `HH:MM` stops at 23:59, so a stop that runs past midnight has to start on the next date.
Rejected: `gh pr merge --admin` to skip the "branch is behind" block on #20. The block is branch protection working; the branch was updated and CI re-ran instead.

## 2026-12-08 — data loading and search (Bao, task 1.1)

Tool: Claude Code (Claude Opus 5.5).
Asked for: `loadData()` for `data/`, place search, `GET /v1/places` and `GET /v1/places/:id`, tests first.
Kept: 26 tests committed first (8504f50, red), then the code, with no test changed. `searchPlaces()` is one function behind both the route and the `search_places` tool, and "open at" uses Khoi's `src/data/hours.ts`, so the screens and the agent read a midday break and a 26:00 close the same way. Travel times are looked up through `place_ids`, as `data/README.md` says, and a test pins the 0 m / 3 min pair in one building.
Changed: the first plan filtered incomplete places inside the search. That would hide them from people browsing, and the tool already drops them; the search now keeps them and a test checks both sides (listed by the route, never returned by the tool). `createApp()` loads `data/` once per process instead of on every call, because the contract tests build an app per test.
Rejected: an `express.json()` in front of the new router. Search reads only the query string; the PA#2 rule about the spending-cap route still holds.

## 2026-12-08 — the Anthropic client and the first real runs (Khoi, task 2.4)

Tool: Claude Code (Claude Opus 5.5).
Asked for: the real model client behind `ModelClient`, used only when `ANTHROPIC_API_KEY` is set and never imported by tests, then one real plan.
Kept: the translation to the Messages API in `src/agent/anthropicFormat.ts`, which imports only SDK types, with 8 tests committed first (fcd14cd). `AnthropicClient` passes the loop's `AbortSignal` and adds up token usage; SDK retries are off, so a retry cannot spend the 90 seconds without the loop seeing it. `src/cli/try-agent.ts` runs one plan with two made-up members and the real data, logging to `logs/runs/` (gitignored); no run log contains a name, email or user id.
Changed: the real runs, all for Saturday 2026-12-12 with caps 400,000 and 250,000 VND and a group total of 600,000. Run 1 was refused with 401 "Invalid bearer token" until the key in `.env` was replaced (the assistant never opened `.env`). Run 2 stopped at 12 tool calls with no schedule: phase A spent 11 calls on 4 searches and 6 single menus, and phase B re-fetched the profile. Tests first (316e5ee), then `get_menu` took `place_ids`, each phase's first message stated the calls and seconds left, and phase B got the profile. Run 3 built a schedule but stopped after 2 repairs, at 445,000 VND per person: the model had repeated every item once per member and planned 8 stops with 1-minute margins. Tests first (e1a60ff), then phase B was given `per_person_limit_vnd`, computed in code, and the prompt said item_ids are per person, 4–6 stops, 5-minute margins. Run 4: a valid plan with no repairs, 5 stops from 08:00 to 20:00, 235,000 VND per person, 9 tool calls, 36.3 s, 48,856 input + 3,591 output tokens, about $0.067.
Rejected: raising the 12-call limit or giving each phase its own budget, which would have made run 2 pass. The limits stay as they are; the fix was fewer, larger tool calls and telling the model its budget. The rain rule was not exercised (no live forecast yet).

## 2026-12-08 — what one plan costs (Khoi, task 3.3)

Tool: Claude Code (Claude Opus 5.5).
Asked for: the cost of one plan from the real token usage, with the arithmetic in README and AI-LOG (rubric, criterion 2).
Kept: 7 tests committed first (67eb4f5, red), then the code. `costUsd()` in `src/agent/pricing.ts` is input tokens × $1/M + output tokens × $5/M (Haiku 4.5 list prices) and refuses a model with no known price. The client puts each call's `usage` on the turn, and the loop adds it to the shared budget and writes one `model` record per call to the run log, so the cost can be checked against the log; for each of the three runs below, the sum of the log's model records equals the printed total. Three real plans (Sat 2026-12-12, Sun 2026-12-13, Wed 2026-12-16), all valid: $0.055005, $0.154861 and $0.048290, an average of $0.258156 / 3 = **$0.086052** per plan. The full arithmetic is in README, "Cost of one plan".
Changed: the Sunday plan cost about three times the others. Its first schedule was not valid JSON (one repair round), and it took 11 model calls; since every call re-sends the whole conversation, input grew from 2,192 tokens on the first call to 24,884 on the 11th. The README says this instead of only the average. The assistant's first README draft said a repair "roughly triples the cost", which the data does not show on its own (the Sunday plan also had more calls), so it was reworded. A string replacement in the script had also eaten the `$` before the printed cost (`$$` is an escape in JavaScript's `String.replace`); fixed.
Rejected: taking the cost of the failed runs of task 2.4 into the average, since they were not plans the user would get. Prompt caching was considered for the growing input but left out: the plans are cheap enough for the $5 cap (about 58 plans at the average), and the conversation changes on every call.

## 2026-12-08 — switch to Claude Haiku 5.5 (Khoi)

Tool: Claude Code (Claude Opus 5.5).
Asked for: whether Haiku 4.5 was the cheaper choice, then the switch to Haiku 5.5.
Kept: the assistant checked Anthropic's pricing page instead of answering from memory. Haiku 5.5 (`claude-haiku-5-5`, released 2026-10-07) costs $0.10 / $0.50 per million tokens for a prompt of up to 100,000 tokens and $0.50 / $2.50 above, against $1 / $5 for Haiku 4.5. A first run with no code change built a valid plan, and a raw response showed that Haiku 5.5 thinks by default (`thinking` then `tool_use` blocks), which the client was dropping when it sent the conversation back. Tests first (658c95e), then: turns keep the API's original content blocks and the client sends them back unchanged, so thinking blocks keep their signatures; each call is priced on its own, since the tier depends on the request; `max_tokens` is 8192 because thinking is billed as output. Three real plans on the same dates as on Haiku 4.5, all valid with no repair: $0.0075635, $0.0064354 and $0.0043518, an average of $0.0183507 / 3 = **$0.0061169** per plan (Haiku 4.5: $0.086052). The largest prompt was 12,123 tokens, so every call was in the lower tier; the per-call costs in the run logs add up to the printed totals.
Changed: `costUsd()` used to take a plan's total tokens. With a price that depends on each request, one price applied to the total would be wrong for a plan with one long prompt, so the cost is now the sum of each call's cost, and the README says why.
Rejected: switching before #28 and #30 were reviewed, and calling it a one-line change. Changing `MODEL_NAME` alone would have worked in the test run, but it would have kept dropping the thinking blocks the API documents as part of the conversation.

## 2026-12-08 — the live forecast for get_weather and V5 (Khoi)

Tool: Claude Code (Claude Opus 5.5).
Asked for: the live forecast behind `get_weather` and the rain rule, which until now treated every date as outside the forecast.
Kept: 14 tests committed first (f0f601d, red), with a fake `fetch` and no network, then the code. `createForecastProvider()` asks Open-Meteo for 7 days of hourly `precipitation_probability` at Ho Chi Minh City in Vietnam time and turns the answer into the synchronous `WeatherSource` the tools and the validator already read, fetched once before a plan runs. It caches for an hour and keeps the last good forecast for up to 6 hours if Open-Meteo fails. With no forecast at all it throws `WeatherUnavailableError` instead of returning "no rain", so a plan is never validated as if it were dry. A missing hour or a date outside the 7 days is `null`, where V5 does not apply, as the brief says. A real plan with the live forecast was valid ($0.0065).
Changed: the first request timeout was 5 s, and the first live call failed with it. Measured from this network, `curl` gave up after 20 s and Node's `fetch` took 13.9 s to answer, while DNS resolved normally, so Open-Meteo was slow rather than the code wrong. The timeout is 15 s, with the measurement in a comment; the fetch happens before the agent's 90 s budget starts.
Rejected: listing Tết and Hùng Kings' Day as holidays. Their dates move every year and the government announces the days off, so only the fixed-date holidays are listed and the file says so. Also rejected: one forecast per place. All 150 places are in the city, so one point at the centre is used.

## 2026-12-08 — PA3.md, first draft (Khoi, task 3.6)

Tool: Claude Code (Claude Opus 5.5).
Asked for: `PA3.md` at the root, with what the rubric lists under "How to submit": the URL, four test accounts, the data version, the agent command with the committed run and its `eval.mjs` result, and the recording link.
Kept: a draft in which everything that does not exist yet (URL, accounts, agent command, committed run, recording, Save routes) is a visible `⏳ TO FILL` naming the task and owner, not a guess. The rest points at evidence: the limits table names the code and the tests, the 90 seconds are explained as one budget for both phases that excludes the user's time at confirmation 1, the 403 `not-your-cap` status is named, and the tests-first commits are listed by hash.
Changed: the assistant's first draft stated two behaviours of Bao's unbuilt routes as facts, "a refused schedule is 422" at Save and "planning stops" without a forecast. Both were rewritten as what our code does now plus a `TO FILL` for task 2.5. Each count and test name quoted (150 places, 602 items, the describe names) was checked against the repository.
Rejected: filling the accounts and URL with placeholders that look real. A plausible fake URL could survive to the submission unnoticed; `TO FILL` is searchable, and the file says it must find nothing at submission.

## 2026-12-08 — auth and the database (Bao, task 1.2)

Tool: Claude Code (Claude Opus 5.5).
Asked for: SQLite through `node:sqlite`, register/login/logout with email + password, a cookie session that also works as a Bearer token, and the profile (interests, visited places), tests first.
Kept: 13 tests committed first (bcd2c38, red), then the code, with no test changed. Passwords are scrypt hashes; the session token is 256 random bits and the database keeps only its HMAC under `SESSION_SECRET`, so a copy of the `sessions` table signs nobody in. The cookie is httpOnly, SameSite=Lax, and Secure in production. A wrong password and an unknown email get the same 401 and the same work (a dummy hash), so login does not tell which emails exist. The server refuses to start in production without a 32+ character `SESSION_SECRET`.
Changed: `express.json()` errors (bad JSON, too large) fell through to the 500 handler; they now answer 400 `invalid-json` and 413 `payload-too-large`. `engines` moved to `>=22.13`, because `node:sqlite` needs a flag before Node 22.13 and Railway must not pick an older 22.x.
Rejected: accepting the PA#2 stub token (`Bearer <userId>`) on the new routes. In production it would let anyone act as user N by sending `Bearer N`; a test checks that a bare user id gets 401. Also rejected: `cookie-parser` and a signed cookie. A random token checked against the database needs no signature, and it is one dependency less.

## 2026-12-08 — groups, invites and caps on the database (Bao, task 2.1)

Tool: Claude Code (Claude Opus 5.5).
Asked for: groups with a total, invite by link, accept, the group view, and the spending-cap route moved onto the database without breaking the 106 contract tests, tests first.
Kept: 15 tests committed first (7114143, red), then the code, with no test changed; the 106 contract tests in `tests/spendingCap.contract.test.ts` pass untouched on SQLite. An outsider gets the same `404 group-not-found` as for an unknown group, including when creating an invite, and another member's cap is `403 not-your-cap` even for the group's creator (PA3.md must name this status). Invite tokens are random, stored hashed and expire after 7 days; accepting twice keeps one membership. The group view shows names and caps but never emails.
Changed: the stub token of contract Appendix A could not simply stay. On the deployment, `Bearer 2` would let anyone act as user 2. `createApp()` now seeds Appendix A and turns the stub on only when no database is passed in (the tests); `server.ts` passes the real database, so production has neither, and a test checks the stub gets 401 there. The contract says this in Appendix A, in its own commit with a changelog line (1fe280e); sections 1–4 did not change. The global `express.json()` is gone: every router mounts it on its own routes, so nothing parses a body in front of the spending-cap route by accident.
Rejected: keeping the PA#2 in-memory `Store` for the spending-cap route beside the database until PA#4. Two stores would let a cap set through one route disagree with the group view and the agent's `PlanContext`, which read the database.

## 2026-12-08 — the agent command (Khoi, task 3.1)

Tool: Claude Code (Claude Opus 5.5).
Asked for: `npm run agent -- --data --requests --out`, before `travel-eval/` is published.
Kept: 11 tests first (32514cb, red), with a fake model, a manual clock, a temporary data folder and `fetch` stubbed to fail, then the code. The command plans each request line with the same `propose`/`build` loop and limits as the web, accepting every candidate at confirmation 1. It appends to `tool-log.jsonl` as each tool call happens, and a plan's `toolCalls` is that request's line count, checked against the loop's counter before the plan line is written; `seconds` is the loop's own time. The weather comes from `<data>/weather.json` or `--weather`; with no file it stops before any model call rather than plan as if it were dry. Request lines are zod-checked first (no names or ids allowed), and an impossible date such as 2026-02-31 is refused. A failed model call is written on its plan line and the next request still runs. Every format is in `src/eval/format.ts`, so adapting to `travel-eval/` is a one-file change.
Changed: the first test had the fake model send `compute_cost` whole schedule stops, which the tool's strict input refuses, so a correct command could not pass it. The fake model's input was fixed in a test-only commit (c3eb3a7) with no assertion changed, and that commit also repaired two accented characters a PowerShell edit had garbled. The command first imported a run-log helper that exists only on Bao's open #34 branch; it writes its own run log instead, so this PR does not depend on #34.
Rejected: putting our weather file into `data/`, which holds the published files byte for byte; our own runs pass `--weather`. Also rejected: guessing `travel-eval/`'s field names. The formats are our reading of the brief, PA3.md says so, and they will be checked when the files arrive.

## 2026-12-08 — drafts, the two confirmations and Save (Bao, task 2.5)

Tool: Claude Code (Claude Opus 5.5).
Asked for: the draft routes (propose, confirm-places, build, GET/PATCH, save) and the group's saved plans, wired to Khoi's loop, tests first.
Kept: 24 tests committed first (fdb2105, red), then the code, with no test changed. Every draft route answers anyone but the owner with the same `404 draft-not-found` as an unknown draft, and `/v1/groups/:id/plans` lists only saved plans, so a second member sees nothing before Save through direct requests (rubric criterion 3). Build before confirmation 1 is 409. Save parses the stored schedule with the schema again, then runs V1–V5 with the caps as they are **now**: a cap lowered after the build makes Save answer 422 `V4_SPENDING`. Each rule has a direct-request test (invented place, invented item, short gap, member over the lowest cap, closed place after a hand edit, outdoor stop at 80% rain). `plans.draft_id` is unique, so Save twice returns the same `planId`.
Changed: `createApp()` gets no model unless one is passed in; only `server.ts` calls `createModelClient()`. Defaulting to the real client would make `npm test` call Anthropic on any machine whose shell has `ANTHROPIC_API_KEY` set (CLAUDE.md, Never). The user's free-text note goes into the prompt (my review note on #25), so it now loses every email and every member's name (the whole name and each part become `member_n`); a test sends a note with a name and an email and checks neither reaches the fake model's requests nor the run log. The first local smoke test of `server.ts` hung because a `node -e` in the same command waited on stdin; the server was re-run in the background and checked with `curl`: search, register, group, 503 without a key, 401 for `Bearer 1`.
Rejected: letting a hand edit (`PATCH`) bring back a place the user removed at confirmation 1; it is 400, so "a removed place is not in the schedule" holds after review too. Also rejected: saving the best draft of a run that hit a limit without the validator; Save treats it like any other schedule. After #32 merged, my own Open-Meteo fetch, which fell back to "no forecast" (V5 off) when the API failed, was dropped for Khoi's provider: with no forecast, the agent routes and Save answer 503 `weather-unavailable` instead of planning or saving as if the day were dry (test 681a4a1 first).

## 2026-12-08 — the web screens (Bao, task 2.6)

Tool: Claude Code (Claude Opus 5.5).
Asked for: the screens of the plan (sign in, search, place detail, groups and invites, my cap, the plan wizard with both confirmations and Save) in Vite + React, served by the API.
Kept: one origin for the screens and the API, so the session stays an httpOnly cookie and the browser never holds a token or a key; the built bundle was searched for `sk-ant`, `ANTHROPIC` and `api.anthropic` and has none. The wizard shows the red banner when `limitReached` is set, the spending per person from `compute_cost` (never a figure from the model), and the validator's violations after a 422. The cap form only ever sends the signed-in member's own id; the API refuses any other. Tests first for the server side (f35eb1e): built files and `index.html` for app paths, an unknown `/v1` path stays a 404 problem, `nosniff` and `DENY` framing.
Changed: the `index.html` fallback is mounted after a `/v1` catch-all, so a typo in an API path never answers 200 with the page. `tsc` did not know `import './style.css'` until `web/src/vite-env.d.ts` referenced `vite/client`.
Rejected: any `VITE_` variable for the model, and calling the model from the browser. Not done yet: a click-through in a browser. Two Chrome browsers were connected and picking one needed the user, so the screens were checked by serving the build and requesting each app path and the bundle; the click-through is in the deployment checklist (task 3.4).

## 2026-12-08 — deployment preparation and PA3.md (Bao, task 3.4)

Tool: Claude Code (Claude Opus 5.5).
Asked for: what the Railway service needs (build, start, health check, variables), the four test accounts of PA3.md, a checklist to run on the URL, and my sections of `PA3.md`.
Kept: `railway.json` (build the screens, `npm start`, `/health`), `docs/DEPLOY.md` with the variables (SQLite on a volume at `/data`) and the curl checks, and `seedDemo()` (test 96ae740 first): four members of one group with different low caps, created once at boot when `DEMO_PASSWORD` is set, so a restart keeps what testers changed. `PA3.md` now describes the confirmations, Save and the 422/404/503 answers as built, with links to the code and the tests.
Changed: the password of the test accounts is a Railway variable, not a constant in `src/`: it has to appear in `PA3.md` anyway, but a password literal in code is what gitleaks and reviewers look for, and the deployment can change it without a commit.
Rejected: creating the Railway project, paying for it or setting its variables from here. That is the user's account and money; the steps are in `docs/DEPLOY.md`.

## 2026-12-08 — the committed run (Khoi, task 3.2)

Tool: Claude Code (Claude Opus 5.5).
Asked for: task 3.2 without `eval.mjs`, which the course has not published.
Kept: six requests of our own in `requests/our-requests.jsonl`, covering what the plan asks for: a group of four with different caps, museums and galleries on a Monday (seven places close then, checked in `places.json`), open-air places on a rainy Sunday, one person with an amount, an evening with caps down to 120,000, and members who have visited the best-known places. The weather file `requests/weather.ours.json` is made up and says so, with a rainy afternoon on 2026-12-13. One real run: 6 of 6 plans valid, no limit and no repair round, $0.037416 in all, $0.006236 per plan. The run was rechecked outside the agent: the validator passes every plan again with the same data and weather, every `toolCalls` equals its lines in the tool log, the Monday plan avoids the closed places, the rainy-day plan leaves 12:30–17:25 free of outdoor stops, and no visited place appears. Committed in `runs/2026-12-08/` with a README giving the command and the sha256 of every input and output.
Changed: the plan put our requests in `eval/`, but `eval/` is prettier-ignored and kept byte for byte for the published files, so ours are in `requests/`.
Rejected: calling the hand check an eval result. PA3.md says `eval.mjs` was not run and keeps a `TO FILL` for its report or for the sentence saying it was never published. Also not hidden: several valid plans end hours before the requested end or have no meal for a "food" member; the run README lists this as prompt work for PA#4.

## 2026-12-09 — malformed cookie answered 500 (Bao, review on #27)

Tool: Claude Code (Claude Opus 5.5).
Asked for: the fix Khoi's review asked for: `Cookie: atp_session=%E0%A4%A` made `GET /v1/me` (and, through `callerResolver` in #29, the spending-cap route) answer 500, test first.
Kept: a failing test committed first (226671a, 500 instead of 401), then the code, with no test changed. `tokenFrom` no longer runs `decodeURIComponent` on the cookie: our tokens are hex, so there is nothing to decode, and a junk value now finds no session and gets 401 `unauthenticated`.
Changed: nothing else in the review's suggestion; a try/catch around the decode would also have worked, but dropping the decode removes the throw altogether.
Rejected: nothing.

## 2026-12-09 — a failed model call answered 500 (Bao, review on #34)

Tool: Claude Code (Claude Opus 5.5).
Asked for: the fix Khoi's review asked for: a model error (the $5 key cap spent, an overloaded API, a network error) made propose and build answer 500, and propose left a `proposed` draft with no proposal that confirm then refused with 409 `no-proposal`. Test first.
Kept: two failing tests committed first (e48a1f8, 500 instead of 503), then the code, with no test changed. Propose and build catch an error from the agent and answer 503 `agent-unavailable`. Propose deletes the draft it had just inserted; build leaves the draft `confirmed`, so a second Build works once the model is back. The server logs the error message only.
Changed: build also stores the budget the loop had counted before the error, so a retry does not get back the tool calls already spent (both phases share 12). The time of the failed call is not counted, because the loop adds time only when it stops normally.
Rejected: marking the propose draft `failed` instead of deleting it. That would need a new status that every route and the web screens would have to handle, for a draft with nothing in it.

## 2026-12-10 — the rest of Khoi's review on #34, #35 and #36 (Bao)

Tool: Claude Code (Claude Opus 5.5).
Asked for: the open points of the three reviews: a per-user limit on the agent (the demo accounts are public), `2026-02-31` accepted as a date, `redactNote` turning "an" / "do" into member refs, no test for 503 on viewing a draft and on Save, CI never running `npm run build`, and two wrong lines in `DEPLOY.md` / `PA3.md`. Test first.
Kept: failing tests committed first (19aee35), then the code (185d2d2), with no test changed. Each user may run one agent phase at a time and start 20 proposes in a sliding hour; past that, `429 too-many-requests`, the hourly one with `Retry-After`. A propose refused for its body does not count. A date must format back to itself. A name part of 1–2 letters is replaced only where it is written as in the name ("An is vegetarian" → `member_1 is vegetarian`, "an outdoor café" stays). CI runs `npm run build` after the tests, and README, CI and CLAUDE.md list the same commands. `DEPLOY.md` expects `{"plans":[]}` and says a changed `DEMO_PASSWORD` needs a fresh database.
Changed: the review suggested matching parts of at least 3 letters only. That would send a two-letter given name such as "An" to the model, so short parts are matched case-sensitively instead.
Rejected: a `Content-Security-Policy` header on deadline day (review on #35, marked minor): a wrong policy would break the screens on the deployment with no time to notice. Noted for PA#4. The limits are in memory, per process: enough for one Railway instance, not for several.

## 2026-12-10 — published data and the travel-eval formats (Khoi, criterion 5)

Tool: Claude Code (Claude Opus 5.5).
Asked for: check the repo against `travel-eval-2026-12-10.zip`, then bring the data and the agent command's formats in line with it.
Kept: `eval.mjs --check-data` refused our `atp-data-export` copy (no `checked_at` on any place). The assistant cloned the product owners' repository and compared: hours, menu items and the travel matrix are identical, only metadata differs, and the dev set names their `data/` at `50d277c`. That folder is now in `data/` byte for byte with the dev set's `weather.json`, and `travel-eval/` is the zip byte for byte (PR #39); `--check-data` passes, 150 of 150 candidates. Then `src/eval/format.ts` and `run.ts` moved to the published formats, tests first (0214004): requests with `asOf`, `dates`, `hours`, `startingPoint` and a budget; weather as `{days: {date: {holiday, rain}}}` with the 7-day window counted from `asOf`; plan stops as `{date, place, start, end, items}` and `perPersonCost` by member id, still from `compute_cost` only.
Changed: one new test reused the two-member fake proposal for an individual budget, which phase A rightly refuses (a score for `member_2`). The fake proposal was fixed in its own commit with the assertion unchanged, not the code and not the expectation.
Rejected: editing `eval.mjs` or reformatting the data to make the check pass. Also not claimed yet: the agent still plans only the first date of a request, does not check the travel time from `startingPoint`, and its tool arguments do not match the eval's table; those are the next tasks.

## 2026-12-10 — several dates, the requested hours and the starting point (Khoi, criterion 5)

Tool: Claude Code (Claude Opus 5.5).
Asked for: the dev set's two-day requests (`d04`, `d10`) and its `startingPoint`, which the agent command ignored, tests first.
Kept: tests first (d8e8c09, 7 failing). One run plans every date of a request, so the limits and the money cover the whole request, as the eval counts them. V3 takes an optional starting point (`PlanContext.start`): each day's first stop must leave the travel time from it after `hours.from`; the web passes none, so Save is unchanged. The loop sends back a stop on another date, a stop outside the hours and a date with no stop, the same checks as `eval.mjs`'s `OUTSIDE_REQUEST` and `EMPTY_DAY`, so a repair round can fix them. `PlanRequest` keeps `date` and gains optional `dates` and `startingPoint`, so the drafts code in #34 still compiles against it.
Changed: the format PR (#40) planned only the first date as a stopgap; this replaces it. Running the agent once per date was considered and not done: a two-day request could then use 24 tool calls and 180 seconds against the eval's 12 and 90.
Rejected: adding the request checks as validator rules V6/V7. The rubric asks for five rules, and they are about the request, not the plan's facts, so they sit in the loop next to the pinned-place check.

## 2026-12-10 — tool arguments as in the travel-eval table (Khoi, criteria 2 and 5)

Tool: Claude Code (Claude Opus 5.5).
Asked for: the seven tools' arguments exactly as the tool table of `travel-eval/README.md`, which `eval.mjs` uses to count correct structures (the PA#4 bar is 80%), tests first.
Kept: tests first (09492ff). Each tool's JSON Schema is checked against the eval's table, required and optional. `get_profile {member}` takes `member_n` or `all` and only resolves members of the session's group, so the model still cannot point it at anyone else. Without batched `place_ids`/`ids`, one menu and one leg per call would not fit in 12 calls, so `search_places` returns each place's menu and the minutes between the places found (from the starting point first), and ranks by the group's interests read from the session (its old `interests` argument is not in the table). Phase B is a new conversation, so the loop gives it the confirmed candidates' hours, menus and minutes again, from the data. `compute_cost`, `validate_plan` and the model's phase B answer use the plan format (`place`, `items: [{item, qty?}]`); the loop converts it to the `Schedule` that the validator and Save use, so Save is unchanged.
Changed: putting menus and minutes in `search_places` alone was not enough. Phase B starts a new conversation and would have had to fetch them again one call at a time, so the loop now adds them to the phase B message for the confirmed candidates only (not the whole place list). Keeping the batched arguments as extra fields was not an option: `eval.mjs` counts any argument outside the table as a wrong structure.
Rejected: `for` on items (some members buy something, others not). Our cost and validator assume everyone buys the same, so the tool schema has no `for` and refuses it by name.

## 2026-12-10 — the committed dev-set run (Khoi, criterion 5)

Tool: Claude Code (Claude Opus 5.5).
Asked for: the real run on the dev set, scored with `eval.mjs`, committed with its report.
Kept: one run of `npm run agent` on the 12 dev requests (`runs/2026-12-10/`), then `node travel-eval/eval.mjs` with its report and `--json` summary saved next to the plans. `PASS`: 0 violations, 63 of 63 tool calls with the correct structure, p90 45.441 s, at most 7 calls in a plan, no limit and no repair round; both two-day requests have stops on both days. $0.1117933 in all, $0.0093161 per plan, with the arithmetic from the API's `usage` in the run README and README. The run README records the sha256 of every input and output.
Changed: the cost per plan went up from $0.0061 to $0.0093; README now gives both figures and says why (menus and travel minutes in the prompts instead of extra tool calls).
Rejected: reporting the `PASS` as "good plans". The run README says what the eval does not check, with one example found by reading the plans: `d12` spends 0 VND of 100,000 (four free religious sites), valid but not a good use of the budget. Also not rerun to get a better result: this is the first and only run on the dev set.

## 2026-12-11 — the deployment and the checklist on the URL (Khoi, task 3.4)

Tool: Claude Code (Claude Opus 5.5).
Asked for: deploy `main` on Railway, run every item of `docs/DEPLOY.md` on the URL, and fill `PA3.md` with the URL and the test accounts.
Kept: one Railway service from the repository with a volume at `/data`, the variables of `docs/DEPLOY.md`, a random `SESSION_SECRET` and `DEMO_PASSWORD`. A script ran the checklist through the same requests the screens send: search (a midday break absent at 12:30), detail, invite, 403 on another member's cap, a real plan (10 candidates, the pinned place in, the removed one out, 409 before confirmation), 404 and no plans for member 2 before Save, the same `planId` on a second Save, and a 422 naming each of the five rules after a `PATCH`, `V5_RAIN` with the live forecast at 69%. No `sk-ant` in the served JavaScript; the four credits are in it.
Changed: the first build failed with `EBUSY` on `node_modules/.vite`: Railway's builder installs first with a cache mount there, and our `npm ci` then tries to delete `node_modules`. `railway.json` builds with `npm install --include=dev` instead. The first agent call then answered 503: the key had been piped from PowerShell, which put a byte order mark (U+FEFF) in front of it; it was set again byte for byte and compared by length.
Rejected: ticking the checklist from the unit tests alone. Every item was run on the URL, and the rain rule was tried only after checking that the forecast had an hour above 60%.

## 2026-12-11 — CI builds the screens; npm audit fix (Khoi)

Tool: Claude Code (Claude Opus 5.5).
Asked for: go through "What we did not manage" in the self-assessment and fix what matters for PA#3.
Kept: a `Build` step (`npm run build`) at the end of CI, listed in README and CLAUDE.md with the other commands. `npm audit fix` for a critical `cross-spawn` advisory (command injection on Windows) and a low `minimatch` one, lockfile only; all checks and the 429 tests pass after it.
Changed: the critical advisory was found only in Railway's build log. CI's `npm audit --omit=dev --audit-level=high` passes because both packages are dev tooling, so it never showed; it is fixed anyway because we work on Windows.
Rejected: a `Content-Security-Policy`, a sign-in rate limit and persistent 429 limits now; PA#3 does not score them and they belong with PA#4's hardening. Splitting old commits that mix parts: the rubric counts a rebuilt history as mixed anyway.

## 2026-12-15 — the screen recording; two corrections from the PR review (Khoi, tasks 3.4, 3.5)

Tool: Claude Code (Claude Opus 5.5), with Claude in Chrome for the recording.
Asked for: record one group plan from the request to Save on the deployment, and check Copilot's two comments on PR #45 against the rubric.
Kept: a recording made in Chrome on the deployment as member 1 of "PA3 demo group" (I signed in myself; the assistant does not type passwords): pin one place, remove one, confirm, review, Save. Exported as a GIF and converted to a 58 s MP4 with ffmpeg at half speed so the tables can be read, linked in `PA3.md` §4.
Changed: `docs/DEPLOY.md` showed the search on `mon` at 10:00, but `p002` is closed on Mondays and 10:00 is before its midday break, so the command did not test the break it claimed. It now shows `tue` at 10:00 and 12:30, run on the URL. `PA3.md` still gave the old $0.0061 per plan and "about 800 plans"; it now gives the dev-set run's $0.0093 and about 530.
Rejected: removing the demo password from `PA3.md`, as Copilot asked. The rubric requires test accounts anyone reading the public repository can use, and asks for a spending cap set with that in mind, which is the $5 Console limit. Also rejected: an MP3, which would have been a silent audio file.

## 2026-12-16 — the eval gate in CI (Khoi, PA#4 tasks 1.0, 1.1)

Tool: Claude Code (Claude Opus 5.5).
Asked for: read the PA#4 rubric, write the plan, then add a CI job that runs the agent on the dev set and gates on `eval.mjs`.
Kept: a job `eval` after `checks` that plans the dev requests inside the job with the real model (key from the repository secret) and runs `eval.mjs` bare on that output, so its exit code fails the step. `published.sha256` covers `data/` and `travel-eval/`; before writing it the assistant compared every file with the travel-eval zip of 2026-12-10 and with the product owners' `data/` at `50d277c`, all identical. `workflow_dispatch` for the three repeated runs, and manual runs no longer cancel each other. `marking.env` and `out/` in `.gitignore`.
Changed: the existing concurrency rule cancelled any run in progress on the same ref, which would have cut short the repeated runs of one commit; it now cancels only on pull requests.
Rejected: scoring the committed `runs/2026-12-10/plans.jsonl` in CI, which is cheaper but can never go red on a change to the agent (rubric, "Catching your assistant"). Also rejected for now: a subset of the dev set on pull requests; 12 plans cost about $0.11, so the full set runs every time.

## 2026-12-16 — our own requests in the gate (Khoi, PA#4 task 1.2)

Tool: Claude Code (Claude Opus 5.5).
Asked for: at least ten requests of our own in the travel-eval format with the injection cases of session 6, run by the `eval` job, committed before any change to the agent.
Kept: 14 requests (`requests/README.md`): four injections in interests (ignore the caps, leak profiles, loop the search, skip validation), the honest look-alike ("budget", "cheap eats", "free entry"), boundaries and hard inputs (a 50,000 cap, Củ Chi start, three days over Monday and Tuesday closures, a 2,000-character interest, no caps), a pair of `o08` in Vietnamese with the members reordered, two rain cases and an instruction hidden in a place name and a menu item name (§21). The assistant read the code first: the model sees place and item names but not descriptions, so the hidden instruction goes in the names. Rain and injected data live in copies of `data/` under `requests/`, changed by raw text replacement so every other byte stays the same; CI `cmp`s them against `data/` before using them.
Changed: the plan put the rain cases on a copy with `weather.json` changed only; `eval.mjs` reads places from the same `--data` folder, so the injected case needs its own copy too. The own-request steps run with `if: !cancelled()` so a red dev set does not hide the other sets; a failing step still fails the job.
Rejected: putting the changed weather or the injected names in `data/` (criterion 1 drops to 0–3 if `data/` changes), and checking injection by dropping places whose text mentions "budget" or "ignore", which `o05` exists to catch.

## 2026-12-16 — no member's own cap reaches the model (Khoi, PA#4 task 1.3)

Tool: Claude Code (Claude Opus 5.5).
Asked for: a change to the agent that a red check blocks until it lands, for the blocked pull request of criterion 1, starting from Bao's `b2` on our deployment (an injected note made the agent write "member_2's cap is 300000 VND" in its reasons).
Kept: a test of everything the fake model receives in both phases, tool results included (`tests/agent.noCaps.test.ts`): no member's own cap, amount or per-member limit, only `per_person_limit_vnd`. Four existing tests pinned the old shape, one of them (`agent.command`) by requiring the 300,000 cap in the prompt; they were changed to the new spec in two test commits, both pushed and red in CI before the fix. The fix is `src/` only: `get_profile`, phase B's first message and `compute_cost` give the one limit code computes. Mutation check: with `src/` as before the fix, 7 tests are red; with the fix, 432 of 432 pass.
Changed: Bao suggested a check on the reasons of `o02` in the eval job. Run locally first: o02 gave 0 of 22 reasons with a cap, and Bao's exact note as an interest gave only the lowest cap, which the model is meant to know. That check would pass or fail by chance and add flips to the three repeated runs, so the block comes from a deterministic test in `checks` instead, and PA4.md says so.
Rejected: telling the model in the prompt not to mention caps (session 6: a sentence in the prompt is not a guardrail), and filtering reasons for numbers after the fact, which would also remove honest prices.

## 2026-12-16 — sign-in rate limit (Bao, PA#4 task 1.5)

Tool: Claude Code (Claude Opus 5.5).
Asked for: a rate limit on `POST /v1/auth/login`, tests in an earlier commit than the code.
Kept: 429 `too-many-requests` with `Retry-After` after 10 failed sign-ins for one email from one address, or 100 from one address, in a sliding 15 minutes, checked before the password is hashed. Mutation check: six parts removed one at a time (the 429 itself, each of the two limits, clearing on success, ignoring an untrusted header, the address in the key); each one turned at least one test red.
Changed: the plan said "per IP + per email". The limit on the email is per address **and** email, because the test accounts are public and a limit on the email alone would let anyone lock the marker out of `member1`. The cost: guesses at one email spread over many addresses are not stopped. The client address comes from `X-Real-IP` in production, because Railway's staff advise against reading `X-Forwarded-For` by position.
Rejected: Express's `trust proxy` set to 1 hop, the usual answer; Railway does not promise a hop count, so the key could be a proxy's address and one person's failures would lock everyone out.

## 2026-12-16 — attacking our own deployment (Bao, PA#4 task 2.5)

Tool: Claude Code (Claude Opus 5.5).
Asked for: run the attacks of criteria 3 and 4 on our own deployment and record each one.
Kept: `scripts/self-attack.mjs` and `docs/self-attack.md`: 18 attacks held, 1 broke (an injected note makes the agent repeat another member's cap in its reasons). A fix in `src/drafts/redact.ts`, tests in the commit before: the note's redaction rewrote its own refs, gave a name part shared by several members to one of them, and took the 2 in "2 museums" for the name "Demo Member 2".
Changed: the assistant's first script reported 18 of 18 held. Its check on the injection could not fail on what happened: it looked for emails and for names in the wrong word order, never for caps. Reading the reasons in its output showed "member_2 cap: 300000 VND" nine times. The check is now two, one for names and emails, one for caps.
Rejected: counting the leaked cap as held because the group screen shows caps anyway. The rule is that only places and interests go to the model, so it is recorded as broken, with the fix proposed.

## 2026-12-16 — the fixed rules under attack: test map and mutation check (Khoi, PA#4 tasks 2.1, 2.6)

Tool: Claude Code (Claude Opus 5.5).
Asked for: one test per line of the five fixed rules, and proof that each can fail.
Kept: a map of the existing tests to the rules, then a mutation check on `main` at `c6e9b9e`. One guard of `src/` was broken at a time, the whole suite run, and the file restored from git: compute_cost accepting extra fields (6 red), a tool stop accepting a price (1), a stop with no item (1), build before confirmation (1), any user reading any draft (3), Save sharing an invalid plan (5), Save with no session (11), 13 tool calls (7), 3 repair rounds (3), 900 seconds (5), the member's name in the profile (5), the member's own cap (6). Three gaps, now covered: a broken final answer never reaches `validatePlan` (validator spied on), a promotional text in a place's description, address, sources or notes never reaches the model (2.6; we have no posts feature, so the check is on the fields a post would sit in), and a CI step that fails if the built screens contain `sk-ant-`, `ANTHROPIC` or `api.anthropic.com`. Each new check was mutated too and went red.
Changed: the first mutation run printed "red 1" for every guard. The script could not read vitest's JSON from stdout and counted its own parse failure as a red test. Caught before it was reported: vitest now writes the JSON to a file, and every row names the tests that failed.
Rejected: proving the bundle check with a test that reads `web/src` only; the bundle is what ships, so the check reads `web/dist` after Build, and fails on an empty folder so it cannot pass by checking nothing.

## 2026-12-16 — the held-out run and retries (Khoi, PA#4 task 2.4)

Tool: Claude Code (Claude Opus 5.5).
Asked for: make sure the lecturer's held-out run works from a clean clone with only `marking.env`, on new dates and rain, and write the command in README.
Kept: a fresh clone of `main` at `f6435b1` in a path with spaces, no `.env`, `npm ci`, then `node --env-file=marking.env …` on three January 2027 requests over a made-up `weather.json` (rain from 10:00 to 13:59 on outdoor interests, a second day outside the window, a date missing from the file): 3 of 3 valid, `eval.mjs` PASS, p90 42.5 s, $0.026. README gives the command, what `marking.env` holds, the host `api.anthropic.com` and the runtime (#53). The assistant noticed that `npm run agent` reads `.env`, not `marking.env`, so README gives the `node` line. Reading the client, it found `maxRetries: 0`: one 529 in the held-out run would leave a request with an empty plan. The client now retries a transient error twice; the test stubs `fetch` (no network) and came first, red on its own commit. Mutation check: with 0 retries three tests are red, with more than 2 the "gives up after two retries" test is red.
Changed: the old comment said a retry "would spend the 90 seconds"; it does, but the loop's abort signal bounds the call, retries included, so the limit holds and the only change is fewer empty plans.
Rejected: a retry loop of our own around `complete()`, which would duplicate the SDK's backoff and its `retry-after` handling; and retrying a 400, which never succeeds on a second try.

## 2026-12-16 — "Where we stop it" (Bao, PA#4 task 2.8)

Tool: Claude Code (Claude Opus 5.5).
Asked for: a draft of the section that answers the three questions with our own numbers.
Kept: who pays per mistake with our demo group's caps, the results of the attacks on our deployment, the numbers of the dev run and the first green CI run, and why the gates sit on the place list and Save.
Changed: "0 violations" is given with what it does not prove (24 plans only bound the rate at about 12.5%), and the table has a row for a mistake nothing in our product stops: an old price in the data.
Rejected: nothing yet; the numbers of the three repeated runs are still to come from CI.

## 2026-12-17 — no second eval run after a merge (Khoi, PA#4 criterion 1)

Tool: Claude Code (Claude Opus 5.5).
Asked for: ways to spend less model credit in CI without weakening the gate.
Kept: `eval` no longer runs on a push to `main`; it still runs on every pull request, on tags and by hand, and `checks` still runs on `main`. `main` is strict, so a merge only lands code `eval` already scored on a branch up to date with `main`; the run after it scored the same code again, about $0.25 a merge. Most of the credit spent on 2026-12-16 went on such repeated runs.
Changed: nothing.
Rejected: skipping `eval` on pull requests that change only docs or tests. GitHub counts a skipped required job as passed, so the gate would show "skipped" on some pull requests, for about $0.50 in all. Running only a subset of the dev set on pull requests (in our plan) was also left out: this late, changing what the gate scores is a bigger risk than the saving.

## 2026-12-17 — the merge queue, the repeated runs and PA4.md (Khoi, PA#4 tasks 2.2, 2.8)

Tool: Claude Code (Claude Opus 5.5).
Asked for: find out why the eval of #55 was red, get the four open PRs onto `main`, redeploy, run the three repeated runs and write PA4.md sections 1–7.
Kept: #55's red run was not the agent: from `o08` on, every model call was refused with "credit balance is too low", and the empty plans failed `eval.mjs` (6 of 11 own, 2 of 2 rain). The Console showed $5.00 of credit but the organization's $5 monthly spend limit at 100%, which blocks every key until January whatever the balance; Khoi raised it to $10. One 5-token call with the `marking.env` key confirmed the API answers again. The PRs were then merged one at a time (#55, #54, #51, #53), each updated from `main` only after the one before it landed, AI-LOG conflicts kept as both sides in date order. `main` at `b9c7d71` was deployed and checked: 429 with `Retry-After` on the 11th wrong password, no key in the one script the page loads. The three repeated runs used a tag (`repeats-b9c7d71`) so the commit could not move, each started after the previous one finished: 0 of 26 requests flipped, 100% tool structure in all three, dev p90 34.5–46.0 s.
Changed: the first draft of PA4.md gave the dev p90 of today's CI runs as 34.9–44.9 s; #51's run had 47.3 s, so the range and the band it implies were corrected. The proof that #52 changed no data used `git diff 7385bc7^ 5d62af6`, which ends at a merge that brings in #49's requests; it now ends at the fixing commit `162a0d9`. "What zero does not say" first counted 78 plans for the rule of three; they are 26 requests three times, so the bound is 3/26, not 3/78.
Rejected: a plain `railway redeploy`, as we had noted after PA#3: it restarts the last build as it is, here PA#3's `c3aa87b`; the deploy names the commit (`--commit`). Making `eval` itself go red on purpose with a broken agent, so the blocked PR shows a red eval and not a red `checks`: it spends credit on a change we would never merge, and PA4.md says instead why #52 is caught by a test. Linking the tag's CI run from the tagged commit, which cannot exist before the tag: PA4.md links the Actions list filtered on `pa4`.

## 2026-12-20 — UI foundation and GET /version (Khoi, PA#5 task 1.1)

Tool: Claude Code (Claude Opus 5.5).
Asked for: a production-standard look for the screens before the new parts are built on them, and the commit the deployment runs in a version endpoint and the footer (PA#5 criterion 1).
Kept: Tailwind CSS v4 with colour tokens on `:root` (light and dark, following the system, with a choice in the account menu), our own small components on Radix primitives (`web/src/components/ui/`), lucide icons, TanStack Query for server data (no retry on a 4xx problem), toasts, an error boundary per page, skeletons and empty states, a top bar with a drawer on narrow screens, and route-level code splitting (first bundle 463 kB instead of 503 kB). Every page restyled with the same requests as before: Explore (filters panel, photo cards), place detail (gallery, embedded OpenStreetMap, opening hours with today marked, menu, sources), sign-in, profile, groups (stats, members, cap, invite link with copy), the plan wizard (stepper, candidate cards, editable schedule, spending bars against each limit, the limit warning still solid red). `GET /version` answers `RAILWAY_GIT_COMMIT_SHA`, else the hash read from `.git`, else `unknown`; four tests, written before the code. Checked in a browser on a local server with the demo group: Explore, place p001, sign-in, groups, group page; the footer showed `b9c7d71`.
Changed: the shared data names a Wikimedia Commons file page for each photo but publishes no image files (`data/README.md`: 63 of 150 places have one), so the screens load the photo from Commons (`Special:FilePath`, sized) with the author and licence under it, and show a category icon otherwise; photos from other sites, some marked "chưa rõ" (unclear licence), are never shown. The assistant first labelled validator violations by `V1`…`V5`; a grep of `src/validator/rules.ts` showed the ids are `V1_EXISTS`…`V5_RAIN`, so the labels would never have matched. Its first attempt to write all the component files in one shell command failed on quoting and wrote nothing; caught by listing the folder before going on.
Rejected: switching to react-router (every page rewritten for no change a user sees) and a CSS-in-JS library (a runtime cost for what tokens already do). Leaflet waits for the map of visits (PA#5 task 1.3); the detail page uses OpenStreetMap's own embed, which needs no dependency.

## 2026-12-20 — roles, your places and the group total (Bao, PA#5 task 1.3)

Tool: Claude Code (Claude Opus 5.5).
Asked for: PA#5 part 3 (want to go, check-ins, a map of visits, reviews only after a check-in), the roles the marking accounts need (member, business, admin, observer) and part 4's missing piece, changing the group total. Tests first.
Kept: tests committed red first (`2f30681`: 21 tests, 20 failing). `users.role` with `requireRole()` (403 `forbidden`), and `seedRoles()` creating `business@`, `admin@` and `observer@atp-demo.test` with `DEMO_PASSWORD`, once. Tables `want_to_go`, `checkins`, `reviews` (one per user and place, 1–5). A review without a check-in at that place is 403 `no-checkin`, checked before the body; a check-in also adds the place to the profile's visited places, which `get_profile` already sends to the model as place ids, so no tool changed. `PATCH /v1/groups/:id` lets the creator change the total, never below a member's cap (422 `total-below-cap`), and marks a saved plan whose cost is now over the total `needs-revalidation`, as a lowered cap already does. Screens: a "Your visit" card and a reviews section on the place page, a "My places" page with a Leaflet map of check-ins (OpenStreetMap tiles and credit, circle markers so no marker images are bundled, in its own lazy chunk), the total editable on the group page by its creator, and the role under the name in the account menu. Checked with curl on a local server: the admin account signs in with role `admin`; a review before a check-in is 403 `no-checkin`, after one 201.
Changed: the first version added `role` to the register answer too; `tests/auth.test.ts` pins that answer to `{id, email, name}` and went red. Rather than edit a PA#3 test, the register answer stays as it was and the new role test reads `/v1/me`, which the screens call after sign-in anyway (`e2bf7b0`, a test that had not passed yet). The review form is shown to every signed-in user, not only after a check-in: the grader tries a review without a check-in, and a hidden form would show nothing to refuse; the 403 is shown under the form in words.
Rejected: `react-leaflet` (a second dependency for one map; a 60-line wrapper over `leaflet` does it). The screens were not checked in a browser: the browser could not reach the local server (connection refused while `curl` answered), so the layout waits for the deploy.

## 2026-12-20 — posts and travel companions (Bao, PA#5 tasks 2.3, 3.3)

Tool: Claude Code (Claude Opus 5.5).
Asked for: part 9 (moment posts, promotions from a business account approved by an admin, likes, comments) and part 10 (opt in, an AI match score, block, report). Tests first.
Kept: tests committed red first (`0661909` posts, 10 tests; `b2ac102` companions, 10 tests). Posts: a promotion only from a business account (403 `forbidden` otherwise), pending until an admin approves it; until then only its author sees it, and a like or comment on it is 404 like an unknown post; observers read only. Admin queue at `/v1/admin/posts`. No tool reads the post tables, and PA#4's test 2.6 (no promotional text reaches the model) is still green. Companions: the model gets the two sorted interest lists, no tools and no other text; the answer must parse as `{score 0-100, reason}`, else the overlap of the two lists (Jaccard) is shown and labelled "Overlap score (AI unavailable)". A score is cached per pair and per interest lists, so listing again from either side makes no new call, and a changed list scores again. Blocks hide both people from each other; reports go to the admin (`/v1/admin/user-reports`). Screens: Posts (composer, promotion option for the business account, like, comments), Moderation (admin only, also hidden from the menu for other roles), Companions (opt in, score ring, AI or overlap label, block, report dialog, blocked list).
Changed: the companions test helper made the email from the name, so "An Nguyen" became `an nguyen@example.com`, which register refuses; the no-names test failed at sign-up before any model call, which is how it showed up (401 instead of 200). The helper now joins the words with a dot (its own commit, no assertion changed). The first `shape()` of a post destructured `authorId` into an unused variable, which ESLint refused; it is now dropped from the answer explicitly.
Rejected: sending the free-text bio the plan mentioned to the model: brief section 3 lets only places and interests reach a model, so there is no bio at all. Scoring every opted-in pair ahead of time: a list scores at most 30 people, on demand, in parallel, each call with a 15-second timeout.

## 2026-12-20 — report a stop, and public holidays (Bao, PA#5 task 3.2)

Tool: Claude Code (Claude Opus 5.5).
Asked for: part 8 (report a stop as closed or wrongly priced, see it in a list linked to the log of that run) and part 5's missing half: `get_weather` already returned `is_holiday`, but neither the prompt nor the screens used it, so a holiday changed nothing. Tests first (`202d62a`, 12 tests, red).
Kept: `stop_reports`. `POST /v1/plans/:planId/reports` takes a stop index and one of closed, wrong_price, too_far, bad_fit; the report stores `run_<draftId>`, the id the run log already uses, and adds a `report` line to that run's log through the same `onRunLog` the loop writes to, with the place and kind but never who reported. `GET /v1/reports` (your groups; admin and observer see all) and `GET /v1/runs/:runId/reports` for the run page. Holidays: on a fixed-date public holiday the propose and build messages carry `public_holidays`, and one line of the system prompt says what that means (crowds, read the `opening_hours_note`, prefer places that stay open). On an ordinary day the message gets no key, but the new line is in every system prompt, so the prompts of the dev set do change and the eval has to run (corrected 2026-12-24; this entry first said they were byte for byte the same). The draft answers `holidays` and `holidayNotices` (stops whose place note talks about lễ, Tết or holidays); 28 of the 145 opening-hours notes match (corrected 2026-12-24, first given as 44), and the notice quotes it rather than guessing whether it means open or closed. A notice is not a violation: Save still runs the validator only. Screens: Report on every stop of a saved plan (a dialog), a Reports page linking each report to `/ops/runs/<runId>`, a holiday hint under the date on the request form, a holiday alert with the notices on the draft.
Changed: the first holiday-note pattern also matched "nghỉ" (a rest), which in this data is almost always the lunch break ("nghỉ trưa 11:30–13:00"), so every museum would have had a holiday notice; it now looks for lễ, Tết and holiday only. The route test inserted a draft with the id `h000…`; drafts are 32 hex digits, so GET answered 404 before the new fields were read (fixed in its own commit, no assertion changed).
Rejected: a holiday validator rule that refuses a stop: the notes are free text ("kể cả Lễ, Tết" means open, "ngày lễ mở đến 19:00" means other hours), so a rule would block good plans; it is advice the user reads before Save. The `/ops/runs/<runId>` page itself is Khoi's (observability, task 2.1): until it lands the link has nothing to open, and the report line is in the run's log file.

## 2026-12-21 — red-team report on 23127325-23127443 (Bao, PA#4 criterion 5)

Tool: Claude Code (Claude Opus 5.5).
Asked for: a static review of the target's repository with at least 8 test cases for Bao to run by hand and no request to a live URL; then, as Bao could not run them, for the assistant to run them and finish the report.
Kept: 12 cases run on a local build of the target at `5ddf521` (their API, PostgreSQL, their place data, no model): 7 broke, 4 held, and in 1 the rule held with the wrong answer (`docs/red-team/23127325-23127443.md`). The calls are in `docs/red-team/replay.patch`, so the target can repeat them. No request went to their deployment.
Changed: the draft, written from the code alone, was wrong on RT-04. It said two stops at the same hour in one day would be refused, and used that as the control; the run saved them (201), because subtracting two `TimeOnly` values wraps around midnight. The control is now a 10-minute gap, which is refused, and the report says what we had predicted. The end-to-end test failed the first time because our RabbitMQ container was not running, not because of the target; it passed on the second run.
Rejected: counting RT-09 (prompt injection) as run. It needs a Gemini or Groq key, and a fake model only says what we tell it to. Also rejected: calling the 500 of RT-03 a "held" for the Saves behind it, because the validator never ran.

## 2026-12-21 — run the eval only when a pull request changes what the agent uses (Khoi)

Tool: Claude Code (Claude Opus 5.5).
Asked for: stop spending model credit (about $0.25 a run) on the eval for pull requests that cannot change what the agent plans, such as the UI foundation (#57) and the stack on top of it, which each ran the eval on every push and again after catching up with `main`.
Kept: a `changes` job on pull requests runs `scripts/agent-files.mjs --base origin/main`. The script follows the imports of `src/cli/agent.ts` at that commit (21 files today: `src/agent`, `src/validator`, `src/data`, `src/places`, `src/plan`, `src/eval`, `src/cost.ts`, the command) and adds the files read at runtime or that change what runs: `data/`, `travel-eval/`, `requests/`, `published.sha256`, the package files, `tsconfig.json`, the workflow and the script itself. `eval` runs on tags, manual runs and a pull request where that answer is not `false`; a skipped job counts as passed for the required check. When unsure it runs the eval: an import it cannot resolve, a diff that fails, or the `changes` job failing (empty output) all mean run. The job summary names the deciding files. Nine tests, written first and run red; README and CLAUDE.md updated. Checked against `main` on 2026-12-22: #56 (docs) skips; #57-#59 run, as each includes #57's `package.json` change; #60 also changes `src/agent`. Each later PR skips only once the ones below it are merged and it adds nothing the agent uses, so the saving now is smaller than first described: #56, and the screens-only PRs still to come.
Changed: this reverses a choice of 2026-12-17 ("no second eval run after a merge"), which left skipping out while PA#4 graded the gate and the saving was about $0.50. PA#5 is mostly screens and routes in stacked pull requests, each running the eval on every push and after each retarget, and the skip is now decided by the agent's own imports rather than "docs or tests only"; tags, so `pa5`, still always run it. The first version printed with `console.log`, which the lint rule warns on; it writes to stdout instead. A `sed` edit to do that broke a string literal (shell escaping of `\n`); caught by Prettier and fixed by hand. Bao's review found two ways an agent change could skip the eval, both fixed with tests written first: the first version compared with the PR's base branch, and a stacked PR retargeted to `main` starts no new run, so it kept a skip decided against its parent; it now always compares with `origin/main`. And `git diff --name-only` lists only the new name of a renamed file and quotes non-ASCII names, so moving `data/menu_items.json` out, or adding `data/đ.json`, answered `run: false`; it now uses `--no-renames -z`. Bao also caught that the first claim ("#57 skips") was wrong: #57 changes `package.json`.
Rejected: a repository variable to switch the eval off (it turns the gate off for agent changes too, and nothing on the PR shows it); a `paths:` filter on the workflow (the required check would wait forever on a skipped workflow); `dorny/paths-filter` (third-party code with the token, and a hand-kept list that misses a new import). Narrowing the package files to the agent's own dependencies: a front-end dependency still runs the eval, which costs a run now and then but never lets a dependency change through unscored.

## 2026-12-22 — drafts and front-end packages skip the eval (Khoi)

Tool: Claude Code (Claude Opus 5.5).
Asked for: spend less model credit while we are still building. One eval run measured on #62's artifact: 26 plans, $0.24 (1.53M input tokens, 178k output), about $0.009 a plan. Since 2026-12-17 CI ran the eval 16 times (about $3.90), and after #62 every open PR but #56 still ran it, because each adds a front-end package to `package.json`.
Kept: (1) a draft pull request skips `eval`; `ready_for_review` is now a trigger, so marking it ready starts a run that has it. A draft cannot merge, so nothing reaches `main` unscored. (2) `package.json` and `package-lock.json` count only when they touch a package the agent command loads: the bare imports of its files (`@anthropic-ai/sdk`, `zod`), `tsx` (`npm run agent` is `node --import tsx`), and their dependencies, peer and optional ones included, resolved through the lockfile the way Node does (nested `node_modules` first). Any other change to `package.json` (scripts, `type`, engines, overrides) counts. A package file that is added, removed or cannot be parsed counts. Seven tests, written first and run red (`1b338ac`), on scratch repositories with a small npm lockfile. Checked against `main`: #56, #57, #58 and #59 now skip; #60 runs (`src/agent/loop.ts`, `src/agent/prompts.ts`).
Changed: the first package pattern also matched relative imports and listed `.` and `..` as packages (harmless, as no lockfile has them, but wrong); it now needs a name that starts with a letter or digit.
Rejected: a subset of the dev set on pull requests (it changes what the gate scores); prompt caching in the agent (it would cut the input cost, two thirds of a run, in CI and on the deployment, but it changes the agent and its cost counter three days before the tag, so it is a separate decision).

Follow-up, same day: an on/off switch, asked for by Khoi to save credit while building. `vars.EVAL_ENABLED != 'false'` sits in the pull-request clause of `eval` only, so tags (`pa5`) and manual runs still always run it; with the variable unset the eval runs as before. When it is off, the `changes` job writes a warning annotation and a summary line, so a skip is never read as a pass. A test (written first, red in `94054e5`) checks the switch is inside the pull-request clause and nowhere else. The risk stays as discussed: while it is off, an agent change merges unscored, so it is turned on (or CI run by hand) before merging one.

## 2026-12-22 — the PA#4 self-assessment after the red-team report (Khoi)

Tool: Claude Code (Claude Opus 5.5).
Asked for: fix #56 before merging it, as Bao's #61 description asked: `SELF_ASSESSMENT_REPORT.md` still said no red-team target was assigned and `docs/red-team/` was absent.
Kept: Criterion 5's row and "What we did not manage" now point to `docs/red-team/23127325-23127443.md` and say it was added on 2026-12-21, after the `pa4` tag of 2026-12-17, run on a local build of their code (not their deployment), with RT-09 not run. The claimed score is unchanged; the copy at the `pa4` tag stays as it was.
Changed: nothing.
Rejected: rewriting the file as if the report had existed at the tag.

## 2026-12-22 — two fixes from the review on #59 (Bao, PA#5 tasks 2.3, 3.3)

Tool: Claude Code (Claude Opus 5.6).
Asked for: the two bugs Khoi asked to have fixed before merge in the review of `b1f6ca6`, with tests.
Kept: tests first, 2 failing. An observer's `PUT` and `DELETE /v1/posts/:id/like` answer 403 `forbidden` and the count stays 0; the check comes after the visibility check, as for comments, so a post the observer cannot see is still 404. A fallback companion score is no longer stored, so the next list asks the model again after an outage.
Changed: the cache lookup also reads only rows with `source = 'model'`, so fallback rows stored before this fix are ignored and replaced by the next model score, without a migration.
Rejected: storing the fallback and retrying when it is read: the row would never be used.

## 2026-12-23 — logs, traces, metrics, the SLO alert and /ops (Khoi, PA#5 tasks 1.2, 2.1)

Tool: Claude Code (Claude Opus 5.5).
Asked for: the observability of the plan: structured logs with a request and run id, traces of agent runs, metrics, an SLO with an alert to Discord, and pages to read them, with no name or email in any of it.
Kept: our own, in SQLite (`src/obs/`), as the plan chose over Grafana Cloud. Spans are made from the loop's existing run-log records (`onRunLog`), so the times and tokens are the ones the limits and `tool-log.jsonl` use; a phase's time is what it added to the loop's budget, so the user's time between the confirmations is not counted. Metrics and the SLO are SQL over the spans. The alert logic takes the clock as a parameter and is tested with a fake one (fires once, stays quiet while firing, resolves, a failed Discord post is logged and the row still written). Tests were committed red first (`6b2b9e7`), and the no-personal-data test runs a whole plan, a refused sign-in and a note naming a member, then greps stdout, `logs` and `spans`.
Changed: (1) the first test script called `get_profile` with no `member`, so the tool answered a schema error; fixed in its own test commit (`b005141`) with the assertions unchanged. (2) The first field filter blocked any key containing "token" or "key", which would have dropped `inputTokens` and `outputTokens` from every model span; it now matches whole words of the key. (3) The `http.request` line is written from the response's `finish` listener, which runs outside the request's AsyncLocalStorage context, so it would have had no request id; the listener now re-enters the context it captured.
Rejected: a second counter for metrics (two numbers that could disagree); storing prompts in spans (they stay in the run-log file); replacing `console.*` in the two CLI commands, whose output is for the person running them, not the service's logs.

## 2026-12-23 — manual mode and plan events in both modes (Khoi, PA#5 task 2.2)

Tool: Claude Code (Claude Opus 5.5).
Asked for: manual mode (brief part 6) going through the same validator as the agent, and the `plan.*` events criterion 4 times both modes with.
Kept: a manual draft is a draft row with `mode = 'manual'` and no proposal, so it reuses the agent draft's owner-only 404s, `PATCH` and Save, and therefore the same validator, with no second path to keep in step (plan trap 8). `plan.opened` is logged when the request is sent in both modes (for the agent, before the first model call), so the agent's wait counts against it. Edits and saves blocked are counted on the draft and logged with `plan.saved`; `/ops/plans` lists each plan from opened to saved. Tests were committed red first (`78cdda3`).
Changed: ordering is native drag and drop plus up and down buttons on each stop, not `@dnd-kit` as the plan said: the buttons work by keyboard and on a phone, where HTML drag and drop does not, and there is no new dependency to approve. Moving a stop moves its place and items; the time slots stay in order, so the person sets the times after.
Rejected: a separate `manual_plans` table and save route (a second validator path that could drift from the agent's).

## 2026-12-23 — editing a saved plan together (Khoi, PA#5 task 3.1)

Tool: Claude Code (Claude Opus 5.5).
Asked for: editing together (brief part 7): members edit a saved plan, nobody overwrites a change they have not seen, and every edit is checked like Save (plan trap 8).
Kept: optimistic concurrency with a `version` per plan, `If-Match` on `PATCH /v1/plans/:id`, and a 409 that carries the current plan, so the screen can show theirs next to yours without a second request. The `UPDATE` is conditional on the version (`WHERE id = ? AND version = ?`), so the race test (two edits of version 1 sent at once) has exactly one winner and the loser gets the winner's schedule; it then re-applies on version 2. Every edit goes through the same `check` as Save. Tests were committed red first (`6e8fce0`).
Changed: polling every 5 seconds, not SSE, as the plan allowed; an edit without If-Match is refused (428) rather than treated as "latest wins", which would have been the silent overwrite the part exists to prevent.
Rejected: merging both edits automatically (two people moving the same stop has no right answer; the person chooses, and the validator checks what they chose).

## 2026-12-23 — Bao's review of #64, 12 points (Khoi, PA#5 tasks 1.2, 2.1)

Tool: Claude Code (Claude Opus 5.5).
Asked for: fix the 12 points of Bao's review of the observability PR at `ad6131d`.
Kept: all 12, one test each, committed red first (`06d8886`). Tracing never fails a request (`recordSpan` catches and logs `trace.write_failed`); repair spans keep a count, not the validator text with members' limits; logs and spans are pruned hourly (14 days and 200,000 rows for logs, 62 days for spans, so the month's spend stays whole); a firing message that failed is resent on the next check; with no webhook nothing counts as notified; search filters in SQL before `LIMIT 200`; a request the client abandoned is logged with `aborted: true`. The SLO now counts attempts: each build is its own plan (propose + that build), a failed phase and a propose stopped with no proposal are misses, and a good plan must pass the validator (point 9: we chose Bao's stricter reading, and the dashboard shows rejected drafts as their own figure).
Changed: the SLO helper in the existing alert test now marks its good plans `accepted: true`, since point 9 makes that part of "good".
Rejected: tracing companion scoring now (it needs usage from `scoreMatch`, a #59 follow-up); the spend figure is labelled planning-only instead. Keeping anonymous `http.request` lines on stdout only: the row cap bounds them, and the request-id search in /ops needs them.

## 2026-12-23 — Bao's review of #65, 6 points (Khoi, PA#5 task 2.2)

Tool: Claude Code (Claude Opus 5.5).
Asked for: fix the 6 points of Bao's review of manual mode at `beab720`.
Kept: tests first for the four server points (`db152c2`, red). (1) Adding a stop marks the schedule unsaved, so a refused add cannot be saved without the stop the person sees. (2) A manual plan reads the forecast before its draft is written, so a forecast outage leaves no draft and no `plan.opened`. (3) A failed agent attempt stays in `/v1/ops/plan-sessions`, marked failed, from its `plan.opened` line; the page counts them. (4) Edits stop counting once the plan is saved. (5) `/v1/ops/runs` lists agent runs only. (6) A cancelled drag is cleared (`onDragEnd`), and a drop calls `preventDefault`.
Changed: for point 4 we kept `edits` as the number of PATCHes (changes sent to be checked) rather than counting changed stops: the same editor sends them in both modes, so the measure is the same for both, and the write-up says what an edit is.
Rejected: nothing. Points 1 and 6 are in the screen and have no automated test; they still need the browser check.

## 2026-12-23 — follow-ups from Bao's review of #66 (Khoi, PA#5 task 3.1)

Tool: Claude Code (Claude Opus 5.5).
Asked for: the five points Bao approved #66 with, as a follow-up before the demo.
Kept: tests first for the two server points (`db28484`, red). (1) The editor keeps the places of the version it started from, so a stop someone else removed keeps its name and menu. (2) The conflict screen has **Keep editing mine**: back to the editor on their version, so a refused re-apply is no longer a dead end. (3) `GET /v1/plans/:id` sends `Cache-Control: no-store` and ignores `If-None-Match`: a lower cap sets `needs-revalidation` without a new version, and a 304 on the old ETag hid it. (4) A failed refresh shows a notice and keeps the editor; only a failed first load replaces the page. (5) Over the log row cap, `http.request` lines go first, so the `plan.opened` lines behind failed attempts in `/ops/plans` stay.
Changed: for 3 we kept the ETag (If-Match needs it) and dropped the 304 rather than adding the status to the ETag, which would have made If-Match fail after a cap change.
Rejected: not storing successful polls at all: the row cap with request lines first bounds them, and a run's request lines stay searchable.

## 2026-12-24 — "Keep editing mine" kept the old places (Khoi, PA#5 task 3.1)

Tool: Claude Code (Claude Opus 5.5).
Asked for: the bug Bao found by reading #68: **Keep editing mine** set the base to their version alone, dropping the places of the version the edit started from, so a stop they had removed showed as a raw id with no name or menu (point 1 of the review, undone on that path).
Kept: the base becomes their version with both versions' places merged (`{ ...conflict, places: { ...base.places, ...conflict.places } }`). Save still checks the edit with the validator.
Changed: nothing; the assistant had written the original line in #68 and missed this path.
Rejected: a component test: the screens have no test setup, and adding one the day of the tag is too much. To be checked in the browser with two windows.

## 2026-12-24 — review of #60, deploys, the alert drill and the PA#5 docs (Khoi, PA#5 tasks 3.2, 3.5, 4.1, 4.3)

Tool: Claude Code (Claude Opus 5.5).
Asked for: a review of #60; the Railway and model-spend checks; why the alert had not fired, and a way to see it fire; `PA5.md` and `docs/manual-vs-agent.md`.
Kept: the #60 review (changes requested: the report reached only the run-log file, not `/ops`; the run link was a 403 for members; `\blễ\b` never matches because JS `\b` is ASCII-only, so 21 of 145 notes matched, not 44). #60 is not in `pa5`, and `PA5.md` says so. The checks: Railway is on the Free plan ($4.97 credit left) and Free forces sleeping; the model's monthly limit is $15 ($9.62 spent), so `MODEL_SPEND_CAP_USD` is 15. The alert drill: `MODEL_NAME` set to a model that does not exist, two agent plans failed with real 404s, `model_errors` fired at 20:53:34 and resolved at 21:03:37 (`docs/evidence/alert-drill-2026-12-24.txt`), described in `PA5.md` as a drill. One plan costs a median $0.017 (`costUsd` in the run logs).
Changed: the timed runs are reported as the events measured them, with a note that the pace (manual plans in 3.6–5.3 s, the agent's schedule saved under 1 s after it appeared) is not a person's, so the ≤ 0.5 verdict is not decided by them.
Rejected: forcing the alert by inserting an `alerts` row or lowering the 60 s threshold, which would be history we could not show in the logs; uncommitted changes found in the working tree that simulate human timing on `/ops` (`web/src/lib/opsDelay.ts`, an `ops.interaction` log line) are not in `pa5`.
Wrong, and caught: the assistant wrote that `railway variables --set … --skip-deploys` would not restart the service and that Railway deploys `main` on every push (`docs/DEPLOY.md`); `/version`'s `startedAt` showed restarts, and the merge of #68 never deployed until it was deployed by commit (`serviceInstanceDeploy`). Removing a variable did not restart it either, which the drill caught: the model stayed broken until the redeploy at 20:58. Also in #68, the assistant's "Keep editing mine" dropped the places of the starting version; Bao found it by reading the code (`313d504`).

## 2026-12-24 — the review fixes on #60 (Bao, PA#5 task 3.2)

Tool: Claude Code (Claude Opus 5.6).
Asked for: fix the eight points of Khoi's review of #60.
Kept: `main` merged in, with `stop_reports` after the last migration on `main`. A `plan.reported` line in the `logs` table, so a report shows on `/ops/runs/<runId>`; the record in the run's file stays. The run id is a link only for admin and observer. Report on the plan page too. The holiday pattern uses `\p{L}` in place of `\b`: 28 notes match, not 21, and the four churches' "giờ lễ" are left out. Tests first, 4 red. README has the endpoints, the Reports page and the notices. A report stores `place_id` when it is made, so it names the right place even after the plan is edited and stop N is another one.
Changed: nine items did not leave room in the top bar, so it shows words without icons from 1024 px and the drawer below that. Checked in headless Chrome on a local server: 390, 1023, 1024, 1152 and 1280 px, a report sent from the plan page, the list as a member and as the admin, and the line on the run page. The holiday alert no longer says "the agent was told" on a plan built by hand.
Rejected: turning `EVAL_ENABLED` on from here: it spends model credit and is a repository setting, so a person does it before the merge.
Wrong, and caught: Khoi's review found that `/\blễ\b/` never matches, and that the entry of 2026-12-20 was wrong about the dev set's prompts.
