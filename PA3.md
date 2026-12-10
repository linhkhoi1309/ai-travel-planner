# PA#3: Prototype with the LLM feature running

AI Travel Planner, CSC13114, class 23KTPM1. Team: Nguyen Hoang Gia Bao (23127157), Luong Linh Khoi (23127396). Submitted from the `pa3` tag.

> **Draft.** Every line marked **⏳ TO FILL** must be replaced before the `pa3` tag. Search this file for `TO FILL`; it must find nothing at submission.

## 1. The deployment and the test accounts

- **URL:** ⏳ TO FILL (task 3.4, Bao): the Railway URL.
- **Test accounts:** four members of one group. They hold no real data. Anyone who reads this repository can sign in with them.

| Member | Email                   | Password                                                  | In group                                           |
| ------ | ----------------------- | --------------------------------------------------------- | -------------------------------------------------- |
| 1      | `member1@atp-demo.test` | ⏳ TO FILL (task 3.4: the `DEMO_PASSWORD` set on Railway) | "PA3 demo group", total 2,000,000 VND; cap 500,000 |
| 2      | `member2@atp-demo.test` | same password                                             | same group; cap 300,000                            |
| 3      | `member3@atp-demo.test` | same password                                             | same group; cap 400,000                            |
| 4      | `member4@atp-demo.test` | same password                                             | same group; cap 250,000 (the lowest cap)           |

The accounts are seeded once at boot ([`src/seedDemo.ts`](src/seedDemo.ts)); the password is a Railway variable, never in the code. Deployment and the checks run on the URL: [`docs/DEPLOY.md`](docs/DEPLOY.md).

**Spending, given that the accounts are public.** The model key is limited to **$5 per month** in the Anthropic Console, on a $5 prepaid balance with auto-reload off, so API calls stop when it runs out (README, "Model and spending cap"). One plan costs about $0.0061 on Claude Haiku 5.5, so the cap covers about 800 plans. Each plan is also bounded in code by 12 tool calls, 90 seconds and 2 repair rounds.

## 2. The place data

The product owners' shared data, **[DuyITLOR/ai-travel-planner `data/`](https://github.com/DuyITLOR/ai-travel-planner/tree/main/data) at commit `50d277c`** (December 9, 2026; places checked on 24/11/2026): 150 places, 602 menu items and the motorbike travel-time matrix, the version the dev set names. It is in [`data/`](data/), byte for byte as published, with each file's sha256 in [README](README.md#place-data), together with the dev set's frozen `weather.json`. `node travel-eval/eval.mjs --data data --check-data` passes on it (150 of 150 places can be candidates). The data is never sent to the model as a list: the model reaches it only through the seven tools.

## 3. The agent command and the committed run

- **Command:** `npm run agent -- --data data/ --requests <file> --out runs/<date>/ [--weather <file>]` ([README, "Agent command"](README.md#agent-command)). It reads the weather from a file (`<data>/weather.json` or `--weather`), never the live forecast, and accepts every candidate at confirmation 1. `toolCalls` in each plan is its number of lines in `tool-log.jsonl`. ⏳ TO FILL (task 3.2): the file formats, if `travel-eval/` changes them.
- **Committed run:** [`runs/2026-12-08/`](runs/2026-12-08/): `plans.jsonl` (6 plans), `tool-log.jsonl` (42 tool calls) and a README with the command, the sha256 of every input and output, and what we checked by hand. 6 of 6 plans valid, no limit reached, no repair round, $0.006236 per plan on Claude Haiku 5.5. Rechecked outside the agent: every plan is still valid with the same data and weather, and every plan’s `toolCalls` equals its lines in the tool log.
- **Result reported by `eval.mjs`:** ⏳ TO FILL: the report if `travel-eval/` is published before the deadline; otherwise the sentence “`eval.mjs` was not published by the deadline, so the run has no eval report.”
- **Requests:** our own, [`requests/our-requests.jsonl`](requests/our-requests.jsonl), since the dev set was not published: a group of four with caps 500k / 300k / 400k / 250k, museums and galleries on a Monday (seven places close on Monday), open-air places on a rainy Sunday, one person with an amount, an evening with caps down to 120k, and members who have visited the best-known places. The weather is [`requests/weather.ours.json`](requests/weather.ours.json), made up for the run (a rainy afternoon on 2026-12-13), not a real forecast.

## 4. The screen recording

⏳ TO FILL (task 3.5, Bao): a link to a recording of up to 5 minutes, showing one group plan from the request to Save on the deployment.

## 5. How the rules are met

### The limits, and how the 90 seconds are counted

The limits are constants enforced in [`src/agent/loop.ts`](src/agent/loop.ts), never only in a prompt:

| Limit               | Enforced where                                                                                                                                         | Test (fake model, manual clock, no network)           |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------- |
| **12 tool calls**   | Checked before each tool runs; a failed call counts. A 13th call is never run, even when one model turn asks for 13.                                   | `tests/agent.loop.test.ts`, "the 12 tool calls limit" |
| **90 seconds**      | Every model call gets an `AbortSignal` for the time left, so a call that hangs is aborted at the deadline; the clock is also checked after every call. | "the 90 seconds limit"                                |
| **2 repair rounds** | Checked before each repair message. A schema failure, a missing pinned place and a validator violation each cost one round.                            | "phase B: build", "phase A: propose"                  |

**One budget for one plan.** Phase A (proposing candidates) and phase B (building the schedule) share the 12 calls and the 90 seconds. The time the user spends on confirmation 1, between the two phases, is not counted: the clock runs only while the agent works. Each phase starts by telling the model what is left of the budget. When a limit is reached, the loop stops and returns the best draft so far (the one with the fewest problems) with `limitReached`, and the draft stays private: Save still runs the validator.

### The seven tools

`get_profile`, `search_places`, `get_menu`, `get_travel_time`, `get_weather`, `compute_cost`, `validate_plan` ([`src/agent/tools/`](src/agent/tools/)):

- Every input is a closed zod object. A `userId`, `groupId`, member list or total sent by the model is refused by name, and the JSON Schema the model receives has `additionalProperties: false`. The user, the group and the budgets come only from the session (`ToolContext`).
- The model sees members only as `member_1…member_n`. Names, emails and user ids never reach it; a test checks every request sent to the model in both phases.
- Money is added up only by `compute_cost` ([`src/cost.ts`](src/cost.ts)). A total or per-person cost in the model's output is dropped by the schema and never used. The ticket is a menu item, so `ticket_price_vnd` is never added on top.
- The arguments are exactly those of the tool table in [`travel-eval/README.md`](travel-eval/README.md) (`get_profile {member}`, `search_places {type, district, setting, date, time, priceLevel}`, `get_menu {place}`, `get_travel_time {from, to}`, `get_weather {date, hour}`, `compute_cost` and `validate_plan {stops}`), checked by a test against each tool's JSON Schema. `get_profile`'s `member` only picks among the session's members. `search_places` ranks by the group's interests from the session and returns each place's menu and the travel minutes between the places found, so a plan fits in 12 calls without batched arguments.
- `search_places` never offers a place with no opening hours, no ticket price or no menu.
- `get_weather` and the rain rule use the live Open-Meteo forecast on the deployment ([`src/weather/openMeteo.ts`](src/weather/openMeteo.ts)). With no forecast available, the forecast provider throws instead of reporting dry weather, and propose, build, viewing a draft and Save answer `503 weather-unavailable` (tests `681a4a1` for propose, `19aee35` for viewing a draft and Save).

### The two confirmations and Save

**Limits per user.** The test accounts are public, so the agent routes limit each user to one running agent phase at a time and 20 proposes in a sliding hour; past either, the answer is `429 too-many-requests` (the hourly one with `Retry-After`). A failed model call (key cap spent, API overloaded) is `503 agent-unavailable` and leaves no empty draft (tests `e48a1f8`, `19aee35`).

**Confirmation 1.** `POST /v1/groups/:id/agent/propose` runs phase A and stores a **draft owned by the caller** with 8–12 candidates. On the plan screen the user pins (📌) or removes (✕) candidates and confirms: `POST /v1/drafts/:id/confirm-places {pinned, removed}`. `POST /v1/drafts/:id/build` answers **409 `places-not-confirmed`** before that. In code, a removed place is dropped from the schedule even if the model returns it, and a missing pinned place is sent back to the model as a repair (`build()` in [`src/agent/loop.ts`](src/agent/loop.ts)). A hand edit cannot bring a removed place back (400).

**Confirmation 2.** The screen shows the schedule, the validator's result and the **spending per person from `compute_cost`**. The user can change dates, times and items or remove a stop (`PATCH /v1/drafts/:id`, schema-checked and re-validated), then presses **Save** (`POST /v1/drafts/:id/save`). A red banner shows when a limit was reached; that draft is still private and still goes through Save.

**Nothing before Save.** Every draft route (`GET`, `PATCH`, `confirm-places`, `build`, `save`) answers anyone but the owner with **the same `404 draft-not-found` as an unknown draft**, and `GET /v1/groups/:id/plans` lists only saved plans ([`src/routes/drafts.ts`](src/routes/drafts.ts), tests in [`tests/drafts.test.ts`](tests/drafts.test.ts)). Saving twice returns the same `planId` (`plans.draft_id` is unique).

### The validator

[`src/validator/`](src/validator/) runs the five checks of brief section 3 in the backend. The agent calls it as `validate_plan`, and Save runs it again, also on a schedule the user edited. The model's output passes a zod schema ([`src/agent/schemas.ts`](src/agent/schemas.ts)) before the validator sees it. The validator returns `violations: [{ rule, stop, detail }]`, each naming its rule. At Save, a refused schedule is answered **`422 plan-invalid`** with that list, checked with the caps as they are at Save (a cap lowered after the build is caught). Each rule has a direct-request test at Save in [`tests/drafts.test.ts`](tests/drafts.test.ts): invented place, invented item, short gap, member over the lowest cap, closed place after a hand edit, outdoor stop at 80% rain.

| Rule               | Refuses                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------- |
| `V1_EXISTS`        | an invented place, an invented item, an item from another place's menu                      |
| `V2_OPENING_HOURS` | a stop outside one opening period of that day (a close after 24:00 covers the next morning) |
| `V3_TRAVEL_TIME`   | a gap shorter than the motorbike time, in the direction travelled                           |
| `V4_SPENDING`      | a member above their own amount or the lowest cap in the group; the group above its total   |
| `V5_RAIN`          | an outdoor stop in an hour above 60% chance of rain, within the 7-day forecast              |

The rain rule is proven with a fixed weather file (`tests/fixtures/weather.fixed.json`), whatever the live forecast says. V4 follows the brief's reading; ⏳ TO FILL: confirm it matches `eval.mjs` once `travel-eval/` is published.

### Groups and spending caps

A group has a total; members join by an invite link; each member sets a cap for themselves only. **Changing another member's cap is refused with `403 not-your-cap`**, the status our contract names ([`docs/contract/spending-cap.md`](docs/contract/spending-cap.md)). A non-member gets `404 group-not-found`, as for an unknown group.

## 6. Model and cost

Anthropic **Claude Haiku 5.5** (`claude-haiku-5-5`), called only from the backend. The key lives in the backend's environment and never in the browser bundle. One plan costs **about $0.0061** on average over three real plans, at $0.10 per million input tokens and $0.50 per million output tokens. The arithmetic is in [README, "Cost of one plan"](README.md#cost-of-one-plan) and [AI-LOG.md](AI-LOG.md).

## 7. Tests first: where to look

Each part's tests landed in a commit before its code, and no test was changed in the commit that made it pass. The history is merged with merge commits, never rebased.

| Part                                    | Tests commit                    | Then the code |
| --------------------------------------- | ------------------------------- | ------------- |
| Schemas for the model's output          | `b6a794a`                       | task 0.4      |
| `compute_cost`                          | `7ab972f`                       | task 1.3      |
| **Validator V1–V5**                     | `f578644`                       | task 1.4      |
| Search and data loading                 | `8504f50`                       | task 1.1      |
| Sign-in and the database                | `bcd2c38`                       | task 1.2      |
| Groups, invites, caps                   | `7114143`                       | task 2.1      |
| The seven tools                         | `3b63373`                       | task 2.2      |
| **The agent loop and the three limits** | `a04d482`                       | task 2.3      |
| The Anthropic client                    | `fcd14cd`, `316e5ee`, `e1a60ff` | task 2.4      |
| Cost per plan                           | `67eb4f5`, `658c95e`            | task 3.3      |
| Live forecast                           | `f0f601d`                       | `get_weather` |
| Drafts, confirmations and Save          | `fdb2105`, `681a4a1`, `19aee35` | task 2.5      |
| Screens served by the API               | `f35eb1e`                       | task 2.6      |
| Test accounts                           | `96ae740`                       | task 3.4      |
| The agent command                       | `32514cb`, `c3eb3a7`            | task 3.1      |

## 8. What we did not manage

⏳ TO FILL at submission. Known so far:

- Lunar public holidays (Tết, Hùng Kings' Day) are not marked by `get_weather`'s `is_holiday`; only the fixed-date holidays are.
- No rate limit on sign-in yet (noted for PA#4).
