# PA#3 plan: Prototype with the LLM feature running

**Due:** Thu Dec 10, 22:00 (finish by 20:00). Started Mon Dec 7. **Worth:** 100 points, which is 7% of the course. The PA#2 plan and its evidence are in [`PLAN-PA2.md`](PLAN-PA2.md).

This is the first time the agent runs for real. The grader checks five things: **search and groups on a live deployment**, **the agent working through the seven tools with hard limits**, **two user confirmations with nothing shared before Save**, **a backend validator with five rules**, and **a command-line agent with one committed eval run**. They mark only what they can see: the deployment, this repo and its git history, and the runs they repeat.

| #   | Criterion                            | Points | Owner |
| --- | ------------------------------------ | ------ | ----- |
| 1   | Search and groups, on the deployment | 20     | B     |
| 2   | The agent, through the seven tools   | 25     | K     |
| 3   | The two confirmations                | 15     | B     |
| 4   | The validator in the backend         | 20     | K     |
| 5   | The agent command and a first eval   | 10     | K     |
| 6   | Tests first, one part per commit     | 5      | both  |
| 7   | `AI-LOG.md`                          | 5      | both  |

## Team status (update this table in every PR that finishes a task)

Last updated: 2026-12-08 by Bao.

| Task                                           | Owner | Status                                  | Evidence       |
| ---------------------------------------------- | ----- | --------------------------------------- | -------------- |
| 0.1 Get `travel-eval/`                         | K     | Waiting: not published to us yet        |                |
| 0.2 Railway service + volume + variables       | B     | Config ready; service to create         | docs/DEPLOY.md |
| 0.3 Setup PR (data, deps, Haiku, Never list)   | K     | Done                                    | #20            |
| 0.4 Interface stubs (schemas, cost, validator) | K     | Done                                    | #21            |
| 1.1 Data loading + search                      | B     | Done (tests first: 8504f50)             | #26            |
| 1.2 Auth + database                            | B     | Done (tests first: bcd2c38)             | #27            |
| 1.3 `compute_cost`                             | K     | Done                                    | #22            |
| 1.4 Validator V1–V5 (tests first)              | K     | Done                                    | #23            |
| 2.1 Groups + invites + caps on the DB          | B     | Done (tests first: 7114143)             | #29            |
| 2.2 The seven tools                            | K     | Done                                    | #24            |
| 2.3 Agent loop + limits (tests first)          | K     | Done                                    | #25            |
| 2.4 Anthropic client                           | K     | Done                                    | #28            |
| 2.5 Drafts, confirmations, Save (tests first)  | B     | Done (tests first: fdb2105)             | #34            |
| 2.6 Web screens                                | B     | Done (server tests first: f35eb1e)      | #35            |
| 3.1 Agent command                              | K     | Done: own formats until travel-eval     | #37            |
| 3.2 Committed run + `eval.mjs` report          | K     | Run committed; `eval.mjs` not published | #38            |
| 3.3 Cost per plan with arithmetic              | K     | Done: $0.0061 average (Haiku 5.5)       | #30, #31       |
| 3.4 Deploy + checklist on the URL              | B     | Seed + checklist ready; run on the URL  | docs/DEPLOY.md |
| 3.5 Recording ≤ 5 min                          | B     | To do                                   |                |
| 3.6 `PA3.md`                                   | K     | Draft merged: gaps marked TO FILL       | #33            |
| 3.7 Self-assessment + AI-LOG review            | B + K | To do                                   |                |
| 3.8 Tag `pa3`, zip, submit                     | K     | To do                                   |                |

## How we stay in sync

- Run `git switch main && git pull` before starting work. One task per branch, one PR per task, reviewed by the other person. Merge small PRs the same day (PA#2 lesson: open PRs kept conflicting on this file and `AI-LOG.md`).
- Change the plan or the status only through a PR.
- Course PDFs (rubric, brief, templates) and the `travel-eval/` copy we receive are shared privately; only `eval.mjs`, its README and the data files are committed, byte for byte.

---

## ⚠️ The syllabus rule and the traps (read first)

1. **If a schedule reaches the group before Save, or the agent runs without the limits, criteria 2, 3 and 4 score 0** (60 points). The limits (2 repair rounds, 12 tool calls, 90 s), "drafts are private until Save" and the backend validator come before any polish.
2. **Before Save, the other members see nothing, including through direct requests.** Every draft endpoint returns 404 to anyone but the draft's owner. The grader checks with curl, not only the screens.
3. **Tools never take `userId` or `groupId` from the model.** Tool input schemas don't have those fields; handlers read them from the session context.
4. **The model never does money math.** A total or per-person cost in the model's output is never used. Money comes only from `compute_cost`.
5. **The key never reaches the browser.** No `VITE_` or `NEXT_PUBLIC_` variable holds it. The grader searches the deployed JavaScript.
6. **`eval.mjs` and the data are copied byte for byte**, never edited. Hashes in README.
7. **`toolCalls` and `seconds` in `plans.jsonl` match `tool-log.jsonl`**, or the eval reports `TOOL_COUNT_MISMATCH`.
8. **Tests first.** Validator-rule tests and limit tests land in a commit before, or in the same commit as, the code. One part per commit. No rebase or history rewrite. Never loosen a test in the commit that turns it green.
9. **Unit tests use no network**: fake model, fixed weather file, fixture data in `tests/fixtures/`. The grader cuts the network and kills the container after 15 minutes.

Traps 3–9 go in the **Never** list of `CLAUDE.md` (task 0.3).

---

## Decisions

| Topic             | Decision                                                                                                                                                                                                                                                                                                                                       |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Place data        | The shared set `atp-data-export` (checked 24/11/2026, `places.json` 03/12/2026), copied into `data/` unchanged, with sha256 hashes in README and its name in PA3.md.                                                                                                                                                                           |
| Model             | `claude-haiku-5-5` (Anthropic Haiku 5.5), the client default. PA#2 named Sonnet 5.5; PA#3 first switched to `claude-haiku-4-5-20251001` for the $5 cap, then on 2026-12-08 to Haiku 5.5, about ten times cheaper per token ($0.0061 against $0.086 per plan, README). Tests use only the fake model.                                           |
| Hosting           | **Railway Hobby** (~$5/month). One service: Express serves the API and the built frontend. SQLite on a Railway volume (`DATABASE_PATH=/data/app.db`). Deploys on push to `main`. Secrets in Railway variables. The 4 test accounts are seeded on boot if missing. Render free was rejected: it sleeps after 15 min and has no persistent disk. |
| `travel-eval/`    | Not received yet. **We start without it.** Everything except the agent command's file formats, the weather file format and the committed run is independent of it. All format types live in one file, `src/eval/format.ts`, so adapting is a one-file change. V4 follows the brief until we can check it against `eval.mjs`.                   |
| 90 s and 12 calls | One budget across phase A (propose) and phase B (build). The user's time between the two confirmations does not count. Written in README.                                                                                                                                                                                                      |

### Stack

- Backend: the existing Express 5 + TypeScript app, plus `zod` (schemas), `@anthropic-ai/sdk` and `node:sqlite` (built into Node 22, no native build on Windows).
- Frontend: Vite + React + TypeScript in `web/`, built to `web/dist` and served by Express. Same origin, so no CORS; the session is an httpOnly cookie.
- Auth: email + password (scrypt from `node:crypto`). Sign-in sets an httpOnly, SameSite=Lax cookie. The middleware also accepts `Authorization: Bearer <token>`, so curl and the PA#2 contract tests keep working. The PA#2 stub stays for tests only.
- `express.json()` is mounted only on the new routers, never in front of the spending-cap route (CLAUDE.md rule).
- Data files are loaded once at startup into typed maps (`src/data/load.ts`). The database stores users, profiles, groups, members, invites, drafts and saved plans only.
- Time is Vietnam local (UTC+7). An opening period may end after 24:00 (`"26:00"`); it belongs to the day it opens, so Saturday `17:00–26:00` covers Sunday 01:00.

### The seven tools (`src/agent/tools/`)

Each tool is a zod input schema (`.strict()`) plus a handler `(input, ctx) => output`. `ctx = { userId, groupId, request, data, weather }` comes from the session (web) or the request line (command line), never from the model. A bad call returns a tool error to the model and counts toward the 12.

The arguments are exactly those of the tool table in `travel-eval/README.md`, so `eval.mjs` counts every call in our shape as a correct structure (a test checks each tool's JSON Schema against it).

| Tool              | Input from the model                                                               | Output                                                                                                                                                                                                                            | Notes                                                                                                             |
| ----------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `get_profile`     | `{ member }`: `member_n` or `all`                                                  | interests, visited place ids and limits per member, as `member_1…n`; group total                                                                                                                                                  | never names or emails; an id outside the session's group is a tool error                                          |
| `search_places`   | `{ type?, district?, setting?, date?, time?, priceLevel? }`                        | ≤ 20 places ranked by the group's interests (from the session): id, name, category, district, indoor/outdoor, price level, duration, opening periods, **menu**; plus `travel_minutes` between them, from the starting point first | drops places with no hours, no ticket price or no menu; `priceLevel` is a maximum; `time` needs `date`            |
| `get_menu`        | `{ place }`                                                                        | items: `item_id`, name, kind, `price_vnd`                                                                                                                                                                                         | unknown id → tool error                                                                                           |
| `get_travel_time` | `{ from, to }`                                                                     | minutes and metres                                                                                                                                                                                                                | in the direction travelled                                                                                        |
| `get_weather`     | `{ date, hour? }`                                                                  | hourly rain chance (or one hour), `is_holiday`                                                                                                                                                                                    | web: Open-Meteo, cached; command line and tests: data folder or fixture file                                      |
| `compute_cost`    | `{ stops }` in the plan format: `{date, place, start, end, items: [{item, qty?}]}` | per-person cost, group cost, each limit, lowest cap, total                                                                                                                                                                        | the only place money is added; never adds `ticket_price_vnd` on top of the menu; no `for`: everyone buys the same |
| `validate_plan`   | `{ stops }` in the plan format                                                     | `{ ok, violations: [{rule, stop, detail}] }`                                                                                                                                                                                      | the same function Save uses                                                                                       |

Phase B starts a new conversation, so the loop gives it again what the tools returned about the confirmed candidates (hours, setting, menu, travel minutes), read from the data. The model answers phase B in the same plan format, and the loop turns it into the `Schedule` (`place_id`, `item_ids`) that the validator and Save work on.

Prompts contain only places, interests, dates and money limits. A test asserts that the logged prompt has no name or email.

### The agent flow and its limits (`src/agent/loop.ts`)

1. **Phase A, propose.** The model uses `get_profile`, `search_places`, `get_menu` and returns (zod-checked) 8–12 candidates, each with a 0–10 score per member and one reason, plus a frame for the day (morning / noon / afternoon / evening). Stored as a **draft owned by the caller**.
2. **Confirmation 1.** The user pins or removes candidates: `POST /v1/drafts/:id/confirm-places { pinned[], removed[] }`. Phase B returns 409 until this is done.
3. **Phase B, build.** The model returns the schedule `{ stops: [{place_id, start, end, item_ids}] }` → zod schema → code checks pinned ⊆ stops and removed ∩ stops = ∅ → `compute_cost` + `validate_plan`. A violation or a schema failure sends a repair message. **At most 2 repair rounds.**
4. **Limits in code, not in the prompt.** 12 tool calls, 90 s (an `AbortController` on the model call), 2 repairs. When one is reached, the loop stops and returns the best draft so far (fewest violations) with `limitReached: "tool_calls" | "time" | "repairs"`; the UI shows a red warning. The draft stays private and still needs Save, which still runs the validator.
5. `ModelClient` is an interface: `AnthropicClient` is the real one, `FakeModelClient` replays a script in tests. Each limit has a fake-model test with no network.
6. Run log: one JSON line per tool call (`runId`, tool, args, ok/error, ms) plus the prompts, in `logs/runs/<runId>.jsonl` (gitignored). The command line writes the same records to `tool-log.jsonl`.

### Confirmation 2, Save and visibility

- `GET /v1/drafts/:id` and `PATCH /v1/drafts/:id` (hand edits): owner only, everyone else gets 404.
- `POST /v1/drafts/:id/save` → zod schema → validator V1–V5. A failure is a `422` problem (`type …/problems/plan-invalid`) with `violations[{rule, stop, detail}]`. Success inserts into `saved_plans` with a UNIQUE `draft_id`, so Save twice returns the same `planId`.
- `GET /v1/groups/:id/plans` returns only saved plans. Non-members get 404, like the spending-cap contract.
- Rule ids: `V1_EXISTS` (place and item exist, item belongs to that place), `V2_OPENING_HOURS` (the whole stop fits in one period, overnight included), `V3_TRAVEL_TIME` (gap ≥ matrix minutes), `V4_SPENDING` (each member ≤ the lowest of their own amount and the group's caps; the group ≤ its total), `V5_RAIN` (outdoor stop with an hour above 60% within the 7-day forecast).

### Routes for criterion 1

- `GET /v1/places?category=&district=&open_weekday=&open_time=&price_level=` · `GET /v1/places/:id` (with menu)
- `POST /v1/auth/register|login|logout` · `GET|PUT /v1/me/profile` (interests)
- `POST /v1/groups {name, totalVnd}` · `GET /v1/groups/:id` · `POST /v1/groups/:id/invites` → link `/join/:token` · `POST /v1/invites/:token/accept`
- `PUT /v1/groups/:id/members/:userId/spending-cap` (existing contract: another member's cap → **403 `not-your-cap`**, the status PA3.md names)
- Footer on every page: "Map data © OpenStreetMap contributors (ODbL), routing OSRM · Photos: Wikimedia Commons · Weather: Open-Meteo (CC BY 4.0)".

### The agent command (criterion 5)

```sh
npm run agent -- --data data/ --requests eval/requests.jsonl --out runs/<date>/
```

- Reads places, menus, matrix **and weather from `--data`**, never the live forecast. Writes `plans.jsonl` and `tool-log.jsonl` in the `travel-eval` format.
- Same `runAgent()` and limits as the web. Confirmation 1 is "accept all proposed candidates" in this mode (stated in README).
- `toolCalls` and `seconds` come from the same counter that writes the tool log.
- One real run committed in `runs/<date>/` with its `eval.mjs` report: the dev set if published, otherwise ≥ 5 of our own requests (a group with different caps, a closed weekday, an outdoor place).

### New files

```text
data/                      # shared data, byte for byte (+ weather file from travel-eval)
eval/eval.mjs              # byte for byte, with eval/README.md and the dev requests
eval/our-requests.jsonl
runs/<date>/               # plans.jsonl, tool-log.jsonl, eval-report.txt
src/db.ts  src/auth/  src/data/load.ts  src/places/  src/groups/  src/drafts/
src/agent/                 # loop.ts, model.ts, anthropic.ts, prompts.ts, schemas.ts, tools/
src/validator/             # index.ts, rules/
src/cost.ts  src/eval/format.ts  src/cli/agent.ts
web/                       # Vite React app
tests/fixtures/            # small places/menu/matrix, weather.fixed.json, fake-model scripts
PA3.md
```

---

## Team and roles

| Code  | Member               | Student ID | Owns                                                                                                                                                  |
| ----- | -------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| **K** | Luong Linh Khoi      | 23127396   | money and the agent: `compute_cost`, the validator, the seven tools, the agent loop and limits, the command line and eval run, PA3.md, tag/zip/submit |
| **B** | Nguyen Hoang Gia Bao | 23127157   | the product: data loading, search, auth, groups and invites, drafts and Save, the web screens, Railway, the recording, the self-assessment draft      |

**Interface:** K owns `src/agent/schemas.ts` (candidate and schedule schemas), `validatePlan(schedule, ctx)` and `computeCost(stops, ctx)`. B calls them from the Save route and the UI. K pushes stubs in task 0.4 so B isn't blocked.

## Tasks, in order

Every row is one branch → one PR → one part. _Tests first_ means: push the test commit (red), then the code commit (green), on the same PR. Write AI-LOG entries in the same PR, as things happen. Rows marked 🅴 need `travel-eval/`; everything else can start now.

### Day 0, Mon Dec 7: unblock

| #   | Task                                                                                                                                                                                                                                                  | Owner | Done when                    |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---------------------------- |
| 0.1 | Ask for `travel-eval/` (Classroom, course Facebook group). When it arrives, read the request, plan, tool-log and weather formats and the "Spending" section                                                                                           | K     | formats noted                |
| 0.2 | Railway: Hobby plan, project from this repo (deploy on push to `main`), volume at `/data`, variables `ANTHROPIC_API_KEY`, `MODEL_NAME=claude-haiku-5-5` (or leave it empty), `SESSION_SECRET`, `DATABASE_PATH=/data/app.db`, `NODE_ENV=production`    | B     | public URL answers `/health` |
| 0.3 | `chore/pa3-setup`: data into `data/` unchanged with hashes in README; `zod`, `@anthropic-ai/sdk`; `.env.example` adds `SESSION_SECRET=`, `DATABASE_PATH=`; model switched to Haiku (own commit); `CLAUDE.md` header → PA#3 and Never list → traps 3–9 | K     | merged                       |
| 0.4 | Stub `schemas.ts`, `validatePlan`, `computeCost` with the agreed signatures                                                                                                                                                                           | K     | merged                       |

### Day 1, Tue Dec 8: foundations

| #   | Task                                                                                                                                                                                                                                                                                                                                                                                                        | Owner | Done when |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | --------- |
| 1.1 | `feat/data-search`: loader, `GET /v1/places`, `/:id`. **Tests first:** category, district, price level; open at a weekday/time across a **midday break** and an **overnight `26:00` period** (also from the next day); a place with no hours / ticket price / menu is never a candidate (fixture)                                                                                                           | B     | PR green  |
| 1.2 | `feat/auth-db`: `node:sqlite`, register/login/logout, cookie + Bearer, profile interests. Spending-cap contract tests stay green                                                                                                                                                                                                                                                                            | B     | PR green  |
| 1.3 | `feat/cost`: `compute_cost`. **Tests first:** only the chosen items (no double ticket), per person and group, lowest cap, integer VND                                                                                                                                                                                                                                                                       | K     | PR green  |
| 1.4 | `feat/validator`, **all five rule tests in one commit before the code**: V1 invented place, invented item, item of another place; V2 closed day, outside hours, across a midday break, overnight OK; V3 gap shorter than travel time; V4 member over the lowest cap, group over total; V5 outdoor above 60% in the fixed weather file, indoor OK, beyond 7 days not checked. Each failure names its rule id | K     | PR green  |

### Day 2, Wed Dec 9: the agent and the confirmations

| #   | Task                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Owner | Done when                    |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---------------------------- |
| 2.1 | `feat/groups`: create with total, invite link, accept, group view (members, caps, total). The spending-cap route moves onto the database without breaking its contract tests (403 for another member's cap)                                                                                                                                                                                                                                                                | B     | PR green                     |
| 2.2 | `feat/agent-tools`: the seven tools, zod `.strict()`, `ctx` from the session. **Tests:** `userId`/`groupId` in the args is rejected; `get_profile` returns `member_n`, no names or emails; `search_places` never returns an incomplete place                                                                                                                                                                                                                               | K     | PR green                     |
| 2.3 | `feat/agent-loop`, **limit tests first** with `FakeModelClient` and a fake clock: 12 tool calls → stop + best draft + `limitReached`; 90 s → stop; 2 repairs → stop; pinned forced in, removed forced out; a schema failure counts as a repair; the logged prompt has no name or email                                                                                                                                                                                     | K     | PR green                     |
| 2.4 | `feat/anthropic-client`: the real client (tool use), used only when `ANTHROPIC_API_KEY` is set, never imported by tests. One manual run locally, keeping the token `usage`                                                                                                                                                                                                                                                                                                 | K     | one real plan in the run log |
| 2.5 | `feat/drafts-save`: `POST /v1/groups/:id/agent/propose`, `POST /v1/drafts/:id/confirm-places`, `POST /v1/drafts/:id/build`, `GET/PATCH /v1/drafts/:id`, `POST /v1/drafts/:id/save`, `GET /v1/groups/:id/plans`. **Tests first:** a second member gets 404 on the draft and nothing in `/plans` before Save; build before confirm → 409; Save of an edited draft with a closed place → 422 `V2_OPENING_HOURS`; Save twice → same `planId`; no session → 401; outsider → 404 | B     | PR green                     |
| 2.6 | `feat/web`: sign in, search + filters, place detail with menu and map link, group page (invite link, total, my cap), plan wizard (request → candidates with pin / remove / confirm → schedule with per-person spending, hand edit → Save), red banner on `limitReached`, violation list on 422, attribution footer                                                                                                                                                         | B     | works locally                |

### Day 3, Thu Dec 10: command line, eval, deploy, submit (finish by 20:00)

| #   | Task                                                                                                                                                                                                                                                                                                            | Owner | Done when              |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---------------------- |
| 3.1 | 🅴 `feat/agent-cli`: `npm run agent -- --data --requests --out`, weather from `--data`, tool log written as calls happen. Fake-model test: counts in each plan = its lines in the tool log                                                                                                                       | K     | PR green               |
| 3.2 | 🅴 Requests (dev set or ≥ 5 of ours: group with different caps, closed weekday, outdoor place). Real run, then `node eval/eval.mjs` → commit `runs/<date>/` with the report. Report the result as it is; PA#3 has no pass mark                                                                                   | K     | committed              |
| 3.3 | Cost per plan from the run's `usage`: `input_tokens × input price + output_tokens × output price`, averaged, with the arithmetic in README and AI-LOG                                                                                                                                                           | K     | in README              |
| 3.4 | Deploy `main`. Seed 4 test accounts in one group (low caps, no real data). On the URL: search, detail, invite, caps, 403 on another's cap, full plan to Save, a second member gets 404 on the draft by curl, Save twice, a curl Save of a bad schedule per rule. Search the downloaded JS for `sk-ant`: nothing | B     | checklist done         |
| 3.5 | Screen recording ≤ 5 min: one group plan from the request to Save, then a second member sees it                                                                                                                                                                                                                 | B     | link                   |
| 3.6 | `PA3.md`: URL, 4 accounts, data version, agent command, run folder + eval result, recording link, the 403 status for caps, how the 90 s is counted                                                                                                                                                              | K     | PR merged              |
| 3.7 | `SELF_ASSESSMENT_REPORT.md` (7 rows: 20/25/15/20/10/5/5, evidence on every row, "What we did not manage") and the PA#3 AI-LOG entries                                                                                                                                                                           | B, K  | PR merged              |
| 3.8 | Tag `pa3` on the final `main` commit, push it, CI green on the tag. Zip with `.git` as `23127157-23127396_<total>.zip`, submitted by one member from the student account                                                                                                                                        | K     | submitted before 22:00 |

**If `travel-eval/` hasn't arrived by Wednesday night:** build 3.1 to our best reading of the brief, write ≥ 5 of our own requests, and say so in PA3.md. Without `eval.mjs`, criterion 5 can't reach full marks, so keep asking.

## If time runs short, cut in this order

1. UI polish, photos, an embedded map (a link to OpenStreetMap is enough).
2. Hand editing in the UI beyond "remove a stop / change a time". Keep `PATCH` + Save revalidation in the API: criterion 4 tests it with direct requests.
3. Live Open-Meteo on the deployment: serve a cached forecast file with its date shown (V5 still works).
4. **Never cut:** the limits and their tests, draft privacy, Save → validator, the five rule tests, the agent command and committed run, the deployment.

## AI-LOG material to capture as it happens (criterion 7)

- The assistant puts `userId` or `groupId` in a tool schema, or a total in the model's output schema → Rejected, with how we spotted it.
- A prompt includes a member's name or email → Changed.
- A limit written only in the prompt ("make at most 12 calls") instead of the loop → Rejected.
- It suggests editing `eval.mjs`, the data or a test to go green → Rejected, plus a `CLAUDE.md` line.

## Rules to protect the score

- Validator-rule and limit tests: in a commit before or with the code, never loosened afterwards in the commit that turns them green.
- One part per PR. No rebase, no squash-rewrite after the fact.
- `eval.mjs` and `data/` untouched (hashes in README).
- No real model call in `npm test`. CI has no API key, so a stray real call fails CI.
- Every self-assessment claim links to a file, commit, PR or CI run. Within ±10 of the real mark costs nothing.
