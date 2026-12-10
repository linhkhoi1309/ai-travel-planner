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

`npm run format` rewrites files to fix formatting.

Before these, CI runs a secret scan over the whole git history with [gitleaks](https://github.com/gitleaks/gitleaks) 8.30.1. Any finding fails the job, even for a key that was later deleted. To run it locally, install gitleaks and run:

```sh
gitleaks git --redact --verbose .
```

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

Save runs the validator (V1–V5) on the stored schedule, with the caps as they are at Save, and answers `422 plan-invalid` with `violations[{rule, stop, detail}]`. Saving the same draft twice returns the same `planId`.

## Place data

We use the class's shared place data, **`atp-data-export`**, published by the product owners (places checked on 24/11/2026; `places.json` dated 03/12/2026): 150 places, 602 menu items and the motorbike travel-time matrix. The files are in [`data/`](data/), copied from the published zip **byte for byte** and never edited. `.gitattributes` turns off line-ending conversion for them and `.prettierignore` skips them. Its own README (in Vietnamese) is [`data/README.md`](data/README.md).

| File                      | sha256                                                             |
| ------------------------- | ------------------------------------------------------------------ |
| `places.json`             | `b2ef9a68dfea5e76dc16f535cecaf60f80e956f94b5debb6eba4499e729c6730` |
| `menu_items.json`         | `39614f40b9ee016cd1ba3cf79878c4f6db7780c322bb644f7c0c4f0db355a26c` |
| `travel_time_matrix.json` | `9a00dd2ccc3e06c3c570f0761e1c9503e12f9b0cb90346dfef3d80eb08be7a46` |
| `README.md`               | `cae5ae329e0ab99f6e5f46861bd0da2ec8e6ee68b4df20d362fa29da3fba1dd7` |

Check them with `sha256sum data/*`.

## Agent command

```sh
npm run agent -- --data data/ --requests <requests.jsonl> --out runs/<date>/ [--weather <file>]
```

It plans every line of the requests file with the real model (the key is read from `.env`; it spends tokens) and writes `<out>/plans.jsonl`, one plan per request, and `<out>/tool-log.jsonl`, one line per tool call. It runs the same loop, tools, validator and limits as the web, with two differences:

- **The weather comes from a file,** `<data>/weather.json` or `--weather`, never the live forecast, so a run can be repeated. With no weather file the command stops instead of planning as if it were dry. The file gives the chance of rain (0–100) for each hour of each forecast date; a date it does not list is outside the forecast, where the rain rule does not apply.
- **Confirmation 1 accepts every proposed candidate:** nothing is pinned or removed, and phase B starts at once.

`toolCalls` in a plan line is the number of that request's lines in the tool log, written as each call happens, and `seconds` is the time the agent worked, from the loop's own counter. Every request line is checked before the first model call; members have no names or ids, only interests, an optional cap or amount and visited places. A failed model call is recorded on its plan line and the next request still runs. The formats are in [`src/eval/format.ts`](src/eval/format.ts): our reading of the brief until `travel-eval/` is published. Prompts and model calls go to `logs/runs/` (gitignored).

The committed run is [`runs/2026-12-08/`](runs/2026-12-08/), on our own requests and a made-up weather file in [`requests/`](requests/). `eval/` is kept for the published `travel-eval/` files, byte for byte.

## Model and spending cap

|                           |                                                                                                                                                                                                                                                                         |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Provider and model        | Anthropic, Claude Haiku 5.5 (`claude-haiku-5-5`, the default; `MODEL_NAME` overrides it). Chosen in PA#3 over Sonnet 5.5 (named in PA#2) and then Haiku 4.5, because it is about ten times cheaper per token than Haiku 4.5 and built valid plans with fewer tool calls |
| Spending cap              | **$5 per month**, as the organization's monthly spend limit in the Anthropic Console (it also applies to the workspace that holds the key). The account is prepaid with $5 of credit and auto-reload is off, so API requests stop when the balance runs out             |
| Where the key lives       | `ANTHROPIC_API_KEY` in the backend's local `.env` only. Never in the browser bundle, the repository, a log or CI                                                                                                                                                        |
| Cost of one plan          | **About $0.0061** on average over three real plans on Haiku 5.5 (Haiku 4.5: about $0.086). Measured from the token usage the API reports, priced per call; see "Cost of one plan" below                                                                                 |
| What is sent to the model | Only places and interests, never names or email addresses (brief, section 3)                                                                                                                                                                                            |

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

Output tokens include Haiku 5.5's thinking, which is on by default and billed as output. Every model call sends the whole conversation again, so each extra call costs more than the one before. At the average, the $5 cap pays for about 800 plans. This table will be updated with the committed eval run (task 3.2).

**Before the switch, on Haiku 4.5** ($1 / $5 per million tokens), the same three dates cost $0.055005, $0.154861 (one repair, 11 model calls) and $0.048290: an average of $0.258156 / 3 = $0.086052 per plan, about 14 times the Haiku 5.5 average.
