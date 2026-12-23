# CLAUDE.md

AI Travel Planner (CSC13114, 23KTPM1), team Khoi + Bao. PA#3 (due 2026-12-10 22:00) runs the agent for real: search and groups over the shared data, the agent through seven tools with hard limits, two confirmations, the backend validator, and an agent command with one eval run. The plan and who owns what are in `docs/PLAN.md` (PA#2's in `docs/PLAN-PA2.md`). Written deliverables are in English.

## Stack

- TypeScript (strict, `noUncheckedIndexedAccess`), Node 22, ESM (`"type": "module"`, relative imports end in `.js`).
- Express 5, `zod` for every schema, SQLite through `node:sqlite` (`src/db.ts`, Node 22.13+). Sign-in with email + password; the session is an httpOnly cookie or the same token as `Bearer`.
- Model: Anthropic `claude-haiku-5-5` (Haiku 5.5) through `@anthropic-ai/sdk`, behind a `ModelClient` interface; tests use a fake client.
- Shared data in `data/` (the product owners' `data/` at `50d277c`, plus the dev set's `weather.json`) and the lecturer's eval in `travel-eval/`, published files kept byte for byte (`.gitattributes`, `.prettierignore`, eslint ignores). Committed agent runs go in `runs/<date>/` with their `eval.mjs` report.
- Vitest + Supertest, ESLint (typescript-eslint), Prettier, `tsc --noEmit`. GitHub Actions, job `checks`. Deployed on Railway.

## Commands

```sh
npm ci
npm audit --omit=dev --audit-level=high
npm run lint          # eslint .
npm run format:check  # prettier --check .   (npm run format to fix)
npm run typecheck     # tsc --noEmit
npm test              # vitest run
npm run build         # the screens, into web/dist
npm run dev           # http://localhost:3000, stop with Ctrl+C
```

CI runs the audit, the four checks and the build, in this order, as separate steps (after a gitleaks secret scan). Then the `eval` job (on tags, manual runs, and non-draft pull requests that change what the agent uses, including the packages it loads, unless the repository variable `EVAL_ENABLED` is `false`, decided against `main` by the `changes` job and `scripts/agent-files.mjs`; when unsure it runs) checks `published.sha256`, runs the agent on the dev set with the real model (key from the repository secret) and runs `eval.mjs` on that output, then does the same for our own requests (`requests/own*.jsonl`, on `data/` and our data copies `requests/data-rain`, `requests/data-injected`, which CI `cmp`s against `data/`). README, CI and this file list the same commands; change all three together.

## Conventions

- `docs/contract/spending-cap.md` is the spec for `PUT /v1/groups/{groupId}/members/{userId}/spending-cap`. If code and contract disagree, the code is wrong. Change the contract only in its own commit that says why, with a changelog line.
- Errors are RFC 9457 problem details built with `src/problem.ts`. Money is an integer number of VND, never a float or a string.
- `createApp()` with no `db` returns a fresh in-memory database seeded from contract Appendix A, with the stub token on, so each test starts clean. A `db` passed in (the deployment) gets neither.
- One task per branch, one PR per task, reviewed by the other teammate. Update the status table in `docs/PLAN.md` in the PR that finishes a task.
- Record every assistant-assisted task in `AI-LOG.md` (Tool / Asked for / Kept / Changed / Rejected), as it happens.
- Check a command's exit code by running it bare. `cmd | tail; echo $?` reports `tail`'s exit code, which is how a broken check once looked green (AI-LOG 2026-11-18, scaffold).
- Line endings are LF (`.gitattributes`). CRLF made `prettier --check` disagree between Windows and Linux CI (AI-LOG 2026-11-18, scaffold).
- No body parser (`express.json()`, `express.text()`) in front of the spending-cap route: it answers before the auth and ownership checks, or turns a bad body into a 500. The route reads raw bytes and checks them in contract order (AI-LOG 2026-11-18 and 2026-11-23, spending-cap).
- We work on Windows, in a path with spaces. In Node, use `fileURLToPath(import.meta.url)`, never `new URL(...).pathname`.
- End every answer with a numbered list of the user's next steps.

## Never

- Never put a model API key in the browser bundle, the repo or a log. Keys live in the backend `.env` (Railway variables in production) only, never in a `VITE_` or `NEXT_PUBLIC_` variable.
- Never make a real model call in unit tests; use the fake model client, fixture data and the fixed weather file. Tests must pass with the network cut.
- Never let the model read the database or do money math: data only through the seven tools, money only from `compute_cost`. Never use a total or per-person cost from the model's output. Never send names or email addresses to a model.
- Never read the user or the group from a tool's arguments: tools take them from the session context, and tool input schemas have no `userId` or `groupId`.
- Never let a draft reach other members before Save: draft endpoints answer 404 to anyone but the owner, and Save always runs the validator, also after a limit warning.
- Never enforce the limits (2 repair rounds, 12 tool calls, 90 s) only in a prompt; they live in the agent loop, each with a fake-model test.
- Never write `toolCalls` or `seconds` in `plans.jsonl` from anything but the counter that writes `tool-log.jsonl`.
- Never edit a test, `travel-eval/` (`eval.mjs`, the dev set), the files in `data/` or a validator rule to make a check pass. Never loosen a test in the commit that turns it green, and never change `tests/` and `src/` in the same commit to turn a check green.
- Never add `|| true` or `continue-on-error` to CI. A check that cannot fail proves nothing.
- Never push to `main`, force-push, or rebase shared history. Never `gh pr merge --admin` past a red or unreviewed PR (AI-LOG 2026-11-18, Day 2).
- Never commit `.env` or the course files (rubric, brief, templates, IA#3 `CONTRACT.md`); keep them outside the repo folder, or Prettier checks them locally (AI-LOG 2026-11-18, Bao).

## Permissions

Mirrored in `.claude/settings.json` (`allow` / `ask` / `deny`).

- **Allowed:** read the repo (except `.env`), run the four checks and `npm run format`, read-only git (`status`, `diff`, `log`), edit `src/` and `docs/`.
- **Ask first:** install or remove dependencies; edit `tests/`, `.github/`, `package.json`, `.claude/` or this file; any `git commit`, `git push` or `gh` command that writes.
- **Never:** read or print `.env` or any secret, `git push --force`, push to `main`, `gh pr merge --admin`.
