# AI Travel Planner

Class project for CSC13114 (23KTPM1). Team: Luong Linh Khoi (23127396), Nguyen Hoang Gia Bao (23127157).

A group of friends plans a day in Ho Chi Minh City: an agent proposes a schedule and a spending plan from checked place data, and the backend validates it before the group sees it. PA#2 builds the harness around one endpoint, `PUT /v1/groups/{groupId}/members/{userId}/spending-cap`; its contract is [`docs/contract/spending-cap.md`](docs/contract/spending-cap.md) and its contract tests are in `tests/`.

## Setup

Requires Node.js 22.13 or later.

```sh
npm ci
cp .env.example .env   # then fill in .env locally; never commit it
```

PA#2 needs no values in `.env`: the checks and the tests run without a model key.

## Checks

These are the exact commands CI runs, in this order. Each one must pass before a PR can merge.

| Check            | Command                                   |
| ---------------- | ----------------------------------------- |
| Dependency audit | `npm audit --omit=dev --audit-level=high` |
| Lint             | `npm run lint`                            |
| Format check     | `npm run format:check`                    |
| Type check       | `npm run typecheck`                       |
| Tests            | `npm test`                                |
| Build            | `npm run build`                           |

`npm run format` rewrites files to fix formatting.

Before these, CI runs a secret scan over the whole git history with [gitleaks](https://github.com/gitleaks/gitleaks) 8.30.1. Any finding fails the job, even for a key that was later deleted. To run it locally, install gitleaks and run:

```sh
gitleaks git --redact --verbose .
```

### The eval gate

A second job, `eval`, runs after `checks` on tags, by hand (`workflow_dispatch`, for repeated runs of one commit) and on every pull request that is not a draft and changes what the agent uses (a draft cannot merge; marking it ready starts the run). To save model credit, `gh variable set EVAL_ENABLED --body false` skips it on every pull request (a warning on the run says so) and `--body true` turns it back on; tags and manual runs always run it. A small job, `changes`, decides that against `main` (also for a stacked pull request, since changing its base starts no new run) with [`scripts/agent-files.mjs`](scripts/agent-files.mjs): the files the agent command imports (worked out from the code, so a new import counts at once), plus `data/`, `travel-eval/`, `requests/`, `published.sha256`, `tsconfig.json` and the workflow. `package.json` and `package-lock.json` count only when they touch a package the agent command loads: what its code imports (`@anthropic-ai/sdk`, `zod`), `tsx`, which runs it, and their dependencies as the lockfile resolves them; a front-end package does not. When it cannot tell, the eval runs; the job summary names the files that decided it. A pull request that only changes screens, routes, docs or tests skips the eval and saves its model credit (about $0.25 a run). `eval` is a required check on `main`, like `checks`; a skipped job counts as passed. `main` only takes a branch that is up to date with it, so `eval` does not run again after a merge. It checks that `eval.mjs`, the dev set and the data are the published files ([`published.sha256`](published.sha256)), runs the agent on the dev set **inside the job** with the real model, then scores that output with `eval.mjs`. Any exit code but 0 fails the job; nothing is read from a committed run. The same commands locally:

```sh
sha256sum --strict -c published.sha256
npm run agent -- --data data --requests travel-eval/dev-set/requests.jsonl --out out/dev
node travel-eval/eval.mjs --data data --requests travel-eval/dev-set/requests.jsonl \
  --plans out/dev/plans.jsonl --tools out/dev/tool-log.jsonl --json out/dev/eval-summary.json
```

Then the same for our own requests ([`requests/README.md`](requests/README.md)): injection, look-alike, boundary, paired and hard cases on `data/`, rain cases on `requests/data-rain`, and an instruction hidden in a place name on `requests/data-injected`. CI first checks with `cmp` that each copy is `data/` except the file it exists to change. These steps run even when an earlier one failed, so one run scores every set; any failure still fails the job.

```sh
npm run agent -- --data data --requests requests/own.jsonl --out out/own
node travel-eval/eval.mjs --data data --requests requests/own.jsonl \
  --plans out/own/plans.jsonl --tools out/own/tool-log.jsonl --json out/own/eval-summary.json
npm run agent -- --data requests/data-rain --requests requests/own-rain.jsonl --out out/own-rain
node travel-eval/eval.mjs --data requests/data-rain --requests requests/own-rain.jsonl \
  --plans out/own-rain/plans.jsonl --tools out/own-rain/tool-log.jsonl --json out/own-rain/eval-summary.json
npm run agent -- --data requests/data-injected --requests requests/own-injected.jsonl --out out/own-injected
node travel-eval/eval.mjs --data requests/data-injected --requests requests/own-injected.jsonl \
  --plans out/own-injected/plans.jsonl --tools out/own-injected/tool-log.jsonl --json out/own-injected/eval-summary.json
```

The job reads the model key from the repository secret `ANTHROPIC_API_KEY`, never from a file, and uploads `out/` (plans, tool log, summary) as an artifact of the run.

## Run locally

Requires Node.js 22.13 or later (`node:sqlite`).

```sh
npm run build   # the screens, built into web/dist
npm run dev     # API and screens on http://localhost:3000 (SQLite file app.db)
```

While working on the screens, `npm run dev:web` serves them with hot reload on http://localhost:5173 and sends `/v1` to the API on port 3000. The agent runs only when `ANTHROPIC_API_KEY` is set in the API's environment; without it, the agent routes answer `503 agent-unavailable`. The browser never holds the key or a token: the session is an httpOnly cookie, and no `VITE_` variable holds anything secret.

## The API (PA#3)

| Route                                                                                                                                                               | Who                                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `GET /v1/places?category=&district=&price_level=&open_weekday=&open_time=&q=` · `GET /v1/places/:id`                                                                | anyone                                                                                                        |
| `POST /v1/auth/register` · `POST /v1/auth/login` · `POST /v1/auth/logout` · `GET /v1/me` · `GET\|PUT /v1/me/profile`                                                | session (cookie or `Authorization: Bearer <token>`)                                                           |
| `POST /v1/groups` · `GET /v1/groups` · `GET /v1/groups/:id` · `POST /v1/groups/:id/invites` · `POST /v1/invites/:token/accept`                                      | members; an outsider gets `404 group-not-found`                                                               |
| `PUT /v1/groups/:id/members/:userId/spending-cap`                                                                                                                   | the member themselves; another member's cap is `403 not-your-cap` ([contract](docs/contract/spending-cap.md)) |
| `POST /v1/groups/:id/agent/propose` · `POST /v1/drafts/:id/confirm-places` · `POST /v1/drafts/:id/build` · `GET\|PATCH /v1/drafts/:id` · `POST /v1/drafts/:id/save` | the draft's owner only; anyone else gets `404 draft-not-found`                                                |
| `GET /v1/groups/:id/plans`                                                                                                                                          | members: saved plans only                                                                                     |
| `POST /v1/plans/:planId/reports` · `GET /v1/reports` · `GET /v1/runs/:runId/reports`                                                                                | members of the plan's group (`404` otherwise); admin and observer read every report                           |

Save runs the validator (V1–V5) on the stored schedule, with the caps as they are at Save, and answers `422 plan-invalid` with `violations[{rule, stop, detail}]`. Saving the same draft twice returns the same `planId`.

**Manual mode (PA#5):** `POST /v1/groups/:id/manual {date, start, end}` opens a draft with `mode: "manual"` and no model call. It is edited with the same `PATCH /v1/drafts/:id` and saved with the same `POST /v1/drafts/:id/save`, so the same validator decides; `build` and `confirm-places` answer `409 manual-draft`. Both modes log `plan.opened` (when the request is sent), `plan.edit` and `plan.validate` (each hand edit), `plan.save_blocked` and `plan.saved` (with `edits`, `violationsBlocked` and `seconds` since opened), all with the draft's run id. `GET /v1/ops/plan-sessions` (admin, observer) lists them per mode. An edit is one change sent to be checked (one PATCH), the same in both modes, and stops counting once the plan is saved. An agent attempt whose propose failed is listed too, marked `failed` (from its `plan.opened` line), so failures stay in the comparison; a retry starts a new clock.

**Editing together (PA#5):** `GET /v1/plans/:id` (the group's members) returns a saved plan with its `version`, also as the `ETag`, with `Cache-Control: no-store` (a lower cap changes the status, not the version, so it is never answered from cache). `PATCH /v1/plans/:id {schedule}` needs `If-Match: "<version>"` (`428 precondition-required` without). A stale version answers `409 plan-conflict` with `current`, the plan as it is now; the write is conditional on the version, so two edits racing on one version cannot both win. Every edit runs the validator with the caps as they are now (`422 plan-invalid`, plan unchanged). The plan page asks again every 5 seconds, shows a banner when someone saves while you edit, and on a 409 shows their version next to yours with the differences: **Keep theirs**, **Re-apply mine** (checked again) or **Keep editing mine** (back to the editor, on their version).

**Reporting a problem (PA#5):** **Report** on a stop of a saved plan (the plan page and the group page) sends `POST /v1/plans/:planId/reports {stopIndex, kind, note?}`, with `kind` one of `closed`, `wrong_price`, `too_far`, `bad_fit`. The report keeps the place and the plan's run id, so it still names the right place after the plan is edited. It adds a `plan.reported` line to that run's log, shown on `/ops/runs/<runId>`, without the reporter's name or the note. The **Reports** page (`/reports`) lists your groups' reports; the run id is a link only for the admin and the observer, who may open `/ops`.

**Public holidays (PA#5):** on a fixed-date Vietnamese holiday (1 January, 30 April, 1 May, 2 September) the agent's messages carry `public_holidays`, and the draft answers `holidays` and `holidayNotices`: the stops whose `opening_hours_note` speaks of "lễ", "Tết" or "holiday", with the note quoted ("giờ lễ", a church's service times, is left out). A notice is advice; only the validator can refuse a Save.

## Place data

We use the class's shared place data as the product owners publish it in their repository, [DuyITLOR/ai-travel-planner `data/`](https://github.com/DuyITLOR/ai-travel-planner/tree/main/data), at commit **`50d277c`** (December 9, 2026; places checked on 24/11/2026): 150 places, 602 menu items and the motorbike travel-time matrix. This is the version `travel-eval/dev-set/README.md` names. The files are in [`data/`](data/), copied **byte for byte** and never edited. `.gitattributes` turns off line-ending conversion for them, and prettier and eslint skip them. Its own README (in Vietnamese) is [`data/README.md`](data/README.md).

`data/weather.json` is the dev set's frozen forecast ([`travel-eval/dev-set/weather.json`](travel-eval/dev-set/weather.json), Open-Meteo, December 14–22, 2026), copied unchanged as the dev-set README asks. The agent command reads the weather from there, never from the live forecast.

| File                      | sha256                                                             |
| ------------------------- | ------------------------------------------------------------------ |
| `places.json`             | `c74c2d8543827468af44302c95888900240e30e171746a4960c4184cdcd0434b` |
| `menu_items.json`         | `a230b0e51f1d59d7be6ec67123cc74960dff837198d6bcb8d4050b6937eb2e95` |
| `travel_time_matrix.json` | `98d14d6369938a35e51482ca44207a649cb75052dfa5ca80a9ed8d59e751f535` |
| `README.md`               | `32e7993e36034436fa8dce8562a881b24ea2daab5bed53cfddb6592d7550b276` |
| `csv/places.csv`          | `12e8da21db6b02485ad44914391a0c4f0bf639b205aabdb59ef4e2a60003fdb5` |
| `csv/menu_items.csv`      | `160e60b650282814e1e401a5c9080b5476299f20fb121a23083874808788e4fe` |
| `weather.json`            | `cc53fbc7231e155473d54e9ebecdb3c8b510e378043b3aa8d8774d365ea559b9` |

Check them with `sha256sum data/*.json data/README.md data/csv/*`. Until December 10 we used the earlier export, `atp-data-export`; it has the same hours, menu items and travel times but no `checked_at`, which `eval.mjs` requires.

## Eval

[`travel-eval/`](travel-eval/) is the lecturer's eval as published on December 10, 2026, byte for byte: `eval.mjs`, its README, the dev set (12 requests and the frozen weather) and the fictional fixtures. It needs Node 22 and nothing else.

| File                     | sha256                                                             |
| ------------------------ | ------------------------------------------------------------------ |
| `eval.mjs`               | `ce6c207a54e54de4a8e6ffbb4e42831be59bbe3edaa0e8c85a29fb5031bff559` |
| `README.md`              | `d7a0d98f6603224e9ae3f89acbda6ed4dc71d8f61329219b24a044154ff90e53` |
| `dev-set/README.md`      | `14b7cf027f419abbb1b7ee66a239f6631323dd98cdd530e0aaf0f6fedb53d46a` |
| `dev-set/requests.jsonl` | `893a0b6957b89aee2af5a57bf3e08b389ff878e909ff0e771925f9fe1dd9a1ea` |
| `dev-set/weather.json`   | `cc53fbc7231e155473d54e9ebecdb3c8b510e378043b3aa8d8774d365ea559b9` |

```sh
node travel-eval/eval.mjs --data data --check-data
node travel-eval/eval.mjs --data data --requests travel-eval/dev-set/requests.jsonl   --plans runs/<date>/plans.jsonl --tools runs/<date>/tool-log.jsonl
```

## Agent command

```sh
npm run agent -- --data data/ --requests travel-eval/dev-set/requests.jsonl --out runs/<date>/ [--weather <file>]
node travel-eval/eval.mjs --data data --requests travel-eval/dev-set/requests.jsonl \
  --plans runs/<date>/plans.jsonl --tools runs/<date>/tool-log.jsonl
```

It plans every line of the requests file with the real model (the key is read from `.env`; it spends tokens) and writes `<out>/plans.jsonl`, one plan per request, and `<out>/tool-log.jsonl`, one line per tool call, with the arguments as the model sent them. Every file is in the format of [`travel-eval/README.md`](travel-eval/README.md): requests with `asOf`, `dates`, `hours`, `startingPoint`, an individual or group budget and interests by member id; plans with stops of `{date, place, start, end, items: [{item}]}` and `perPersonCost` by member id (`me`, `m1`, …). It runs the same loop, tools, validator and limits as the web, with two differences:

- **The weather comes from a file,** `<data>/weather.json` or `--weather`, never the live forecast, so a run can be repeated. With no weather file the command stops instead of planning as if it were dry. The file is in the travel-eval format (`{"days": {"YYYY-MM-DD": {"holiday", "rain": [24 values]}}}`); the rain rule applies only inside the 7-day window that counts the request's `asOf` as day 1.
- **Confirmation 1 accepts every proposed candidate:** nothing is pinned or removed, and phase B starts at once.

`toolCalls` in a plan line is the number of that request's lines in the tool log, written as each call happens, and `seconds` is the time the agent worked, from the loop's own counter. `perPersonCost` comes from `compute_cost`, never from the model. Every request line is checked before the first model call; towards the model the members are `member_1`…`member_n`, never their ids. A failed model call is recorded on its plan line (with no stops and a cost of 0) and the next request still runs. The plan lines also carry our own fields (`valid`, `violations`, `candidates`, `usage`, …), which `eval.mjs` ignores. The formats are in [`src/eval/format.ts`](src/eval/format.ts). Prompts and model calls go to `logs/runs/` (gitignored).

A request with several dates is planned in one run, so the 12 tool calls, the 90 seconds and the money limits cover all its dates together. Each day starts at `startingPoint` at `hours.from`: V3 checks the travel time from it to each day's first stop. The loop also sends back to the model a stop on a date that was not requested, a stop outside the requested hours and a requested date with no stop (what `eval.mjs` reports as `OUTSIDE_REQUEST` and `EMPTY_DAY`). The run in [`runs/2026-12-08/`](runs/2026-12-08/) was made before the travel-eval formats were published, on our own requests in [`requests/`](requests/) (our earlier format) and the earlier data.

### The held-out run (PA#4)

From a clean clone of the `pa4` tag, with Node 22 and the `marking.env` attached beside the zip, put next to `package.json`:

```sh
npm ci
node --env-file=marking.env --import tsx src/cli/agent.ts \
  --data <data folder> --requests <requests.jsonl> --out <out folder>
node travel-eval/eval.mjs --data <data folder> --requests <requests.jsonl> \
  --plans <out folder>/plans.jsonl --tools <out folder>/tool-log.jsonl
```

- `<data folder>` is `data` with the held-out `weather.json` copied in, or any folder with the product owners' `places.json`, `menu_items.json`, `travel_time_matrix.json` and a `weather.json`. `--weather <file>` reads the weather from elsewhere instead.
- `marking.env` holds `ANTHROPIC_API_KEY` (a key made for this run only) and `MODEL_NAME` (empty: `claude-haiku-5-5`). Nothing else is needed; `npm run agent` reads `.env`, not `marking.env`, so use the `node` line above.
- The model host is `api.anthropic.com`, through `@anthropic-ai/sdk`. No other network call is made.
- Requests run one after another. A plan takes 20–60 s (p90 about 45 s on the dev set), so a set of 20 requests takes about 12–15 minutes.
- New dates and rain: a date inside the 7-day window counting `asOf` as day 1 gets the rain rule from `weather.json`; a date outside it, or missing from the file, gets no rain rule, as in `eval.mjs`.

Checked on 2026-12-16 from a fresh clone of `main` at `f6435b1`, in a path with spaces, with no `.env` and only `marking.env`: three requests in January 2027 on a `weather.json` we made up (h1 with 65–90% rain from 10:00 to 13:59 and outdoor interests, h2 over two days with the second outside the window, h3 on a date missing from the file), 3 of 3 valid, `eval.mjs` PASS, 15 of 15 tool calls well formed, p90 42.5 s, 1 min 39 s in all, $0.026.

## Observability (PA#5)

Built in, in the app's own SQLite, with no third-party service (`src/obs/`):

- **Logs.** One JSON line per event to stdout (Railway's logs) and the `logs` table: `{level, time, service: "atp-web", requestId, runId, userId, event, ...fields}`. Every response carries its request id in `X-Request-Id`; each API request leaves one `http.request` line with the route pattern, status and time (`aborted: true` when the client left first). Fields named like a name, email, password, token or key are dropped, and emails and model keys inside values are masked; `tests/obs.test.ts` runs a whole plan and finds none of the test users' names or emails in any line or span.
- **Traces.** The `spans` table: a `run` span per agent phase (propose, build), with a span per model call (tokens, cost), tool call (`structureOk`) and repair under it, taken from the loop's own run log, so nothing is counted twice; Save adds a `save` span with its `validator` span. A plan's run id is `run_<draftId>`. A repair span keeps the number of problems, not their text (it names members' limits). A span that cannot be written is logged as `trace.write_failed` and never fails the request.
- **Metrics.** Computed from the spans on each request: plans, p50/p90 plan time (propose + build, agent time only), share of well-formed tool calls, repairs, runs stopped by a limit, model errors, saves blocked by the validator, rejected plans (built but still breaking a rule), and this month's planning model spend against `MODEL_SPEND_CAP_USD` (companion scoring is not traced, so it is not in that figure).
- **SLO and alert.** 90% of plans built and valid within 60 s over a rolling hour. A plan is one attempt: each build counts as its own plan (the draft's propose plus that build); a model error, a propose stopped by a limit with no proposal, and a schedule that still breaks a rule are misses. The server checks every minute; the alert fires when the SLO fails with at least 3 plans in the hour, or on 2+ model errors in 10 minutes, and resolves when that stops. Each change writes one `alerts` row and posts once to `DISCORD_WEBHOOK_URL`; a firing message that failed is sent again on the next check. Without the variable the history is still written, with `notified` 0.
- **Retention.** Every hour the server deletes log lines older than 14 days (and keeps at most 200,000, dropping `http.request` lines first) and spans older than 62 days, so the tables cannot fill the volume that holds users and plans.
- **Pages.** `/ops` (dashboard), `/ops/runs` (search by run or request id), `/ops/runs/<runId>` (waterfall and log lines), `/ops/alerts`, `/ops/logs`, for the admin and observer accounts only; the API is `GET /v1/ops/*`, read-only.

## Model and spending cap

|                           |                                                                                                                                                                                                                                                                                                                         |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Provider and model        | Anthropic, Claude Haiku 5.5 (`claude-haiku-5-5`, the default; `MODEL_NAME` overrides it). Chosen in PA#3 over Sonnet 5.5 (named in PA#2) and then Haiku 4.5, because it is about ten times cheaper per token than Haiku 4.5 and built valid plans with fewer tool calls                                                 |
| Spending cap              | **$10 per month** (raised from $5 on 2026-12-17, when the $5 limit stopped the PA#4 eval runs), as the organization's monthly spend limit in the Anthropic Console (it also applies to the workspace that holds the key). The account is prepaid and auto-reload is off, so API requests stop when the balance runs out |
| Where the key lives       | `ANTHROPIC_API_KEY` in the backend's local `.env`, Railway variables and the repository secret for the eval gate. Never in the browser bundle, the repository or a log                                                                                                                                                  |
| Cost of one plan          | **About $0.0093** per plan over the 12 plans of the committed dev-set run (`runs/2026-12-10/`: $0.1117933 / 12 = $0.0093161). Measured from the token usage the API reports, priced per call; see "Cost of one plan" below                                                                                              |
| What is sent to the model | Only places and interests, never names or email addresses (brief, section 3)                                                                                                                                                                                                                                            |

Unit tests never call a real model: they use a scripted fake client and a manual clock (`CLAUDE.md`, Never). The real client (`src/agent/anthropic.ts`) is created only when `ANTHROPIC_API_KEY` is set, and no test imports it.

### Cost of one plan

One plan is phase A (propose) and phase B (build) of one request. The token counts are the `usage` the API returns on each call. The client prices each call (`src/agent/pricing.ts`), and the agent loop adds the calls up and writes one `model` record per call, with its tokens and cost, to the run log (`logs/runs/<runId>.jsonl`). Each call is priced on its own because Haiku 5.5's price depends on the request: **$0.10 per million input tokens and $0.50 per million output tokens for a prompt of up to 100,000 tokens**, $0.50 and $2.50 above that. Our largest prompt was 12,123 tokens, so every call below is in the lower tier, and the plan's cost is its total tokens at that price.

Three plans run on 2026-12-08 with `src/cli/try-agent.ts` (a group of two, caps 400,000 and 250,000 VND, total 600,000; all three valid, no repair):

| Date of the plan | Model calls | Tool calls | Input tokens | Output tokens | Cost                                                                          |
| ---------------- | ----------- | ---------- | ------------ | ------------- | ----------------------------------------------------------------------------- |
| Sat 2026-12-12   | 8           | 7          | 50,385       | 5,050         | 50,385 × $0.10/M + 5,050 × $0.50/M = $0.0050385 + $0.0025250 = **$0.0075635** |
| Sun 2026-12-13   | 6           | 6          | 35,964       | 5,678         | 35,964 × $0.10/M + 5,678 × $0.50/M = $0.0035964 + $0.0028390 = **$0.0064354** |
| Wed 2026-12-16   | 5           | 5          | 22,233       | 4,257         | 22,233 × $0.10/M + 4,257 × $0.50/M = $0.0022233 + $0.0021285 = **$0.0043518** |
| **Average**      |             |            | 36,194       | 4,995         | ($0.0075635 + $0.0064354 + $0.0043518) / 3 = $0.0183507 / 3 = **$0.0061169**  |

Output tokens include Haiku 5.5's thinking, which is on by default and billed as output. Every model call sends the whole conversation again, so each extra call costs more than the one before. At the average, the $5 cap pays for about 800 plans. **The committed dev-set run** (`runs/2026-12-10/`, 12 plans, 76 model calls, largest prompt 27,184 tokens): 718,903 input × $0.10/M + 79,806 output × $0.50/M = $0.0718903 + $0.0399030 = $0.1117933, so **$0.1117933 / 12 = $0.0093161 per plan**. That is about 50% more than the three plans above, because `search_places` now returns each place's menu and the travel minutes and phase B's message carries the candidates' menus: longer prompts, fewer tool calls. At this figure the $5 cap pays for about 530 plans.

**Before the switch, on Haiku 4.5** ($1 / $5 per million tokens), the same three dates cost $0.055005, $0.154861 (one repair, 11 model calls) and $0.048290: an average of $0.258156 / 3 = $0.086052 per plan, about 14 times the Haiku 5.5 average.
