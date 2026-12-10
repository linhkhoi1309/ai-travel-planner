# Agent command run on the dev set, 2026-12-10

One real run of the agent command on the lecturer's dev set (12 requests, `d01`–`d12`), with the product owners' data and the dev set's frozen weather, then scored with `eval.mjs` as published.

```sh
npm run agent -- --data data/ --requests travel-eval/dev-set/requests.jsonl --out runs/2026-12-10/
node travel-eval/eval.mjs --data data --requests travel-eval/dev-set/requests.jsonl \
  --plans runs/2026-12-10/plans.jsonl --tools runs/2026-12-10/tool-log.jsonl \
  --json runs/2026-12-10/eval-summary.json > runs/2026-12-10/eval-report.txt
```

Model `claude-haiku-5-5`. Confirmation 1 accepts every candidate (README, "Agent command").

| Input / output                                                                        | sha256                                                             |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| [`travel-eval/dev-set/requests.jsonl`](../../travel-eval/dev-set/requests.jsonl)      | `893a0b6957b89aee2af5a57bf3e08b389ff878e909ff0e771925f9fe1dd9a1ea` |
| [`data/weather.json`](../../data/weather.json) (= `travel-eval/dev-set/weather.json`) | `cc53fbc7231e155473d54e9ebecdb3c8b510e378043b3aa8d8774d365ea559b9` |
| `data/` (product owners, `50d277c`) and `travel-eval/eval.mjs`                        | as in the [root README](../../README.md#place-data)                |
| [`plans.jsonl`](plans.jsonl) (12 lines, one per request)                              | `542ce36e1c28cb1bca9ee522433e21be1f63287520b45291c732937309380afb` |
| [`tool-log.jsonl`](tool-log.jsonl) (63 lines, one per tool call)                      | `0771e13216355484a5c245c8e5e76ee90585f9e7e6eee2769da6a7df59aebeea` |
| [`eval-report.txt`](eval-report.txt) (the report of `eval.mjs`)                       | `e2aee919b637059d18bc1cd26ea49999cc06f9415dd9585955b861b209ae95b1` |
| [`eval-summary.json`](eval-summary.json) (its `--json` summary)                       | `882fe749d44d0fdb19480316b68994b3d15bfbd78a5328ed5f765547bd2611f8` |

## Result reported by `eval.mjs`

**`PASS`**, exit code 0. 12 plans for 12 requests, **0 violations**, **63 of 63 tool calls with the correct structure (100%)**, p90 time for one plan **45.441 s**, slowest plan 46.51 s, most tool calls in a plan 7. No plan reached a limit and none needed a repair round. The two two-day requests (`d04`, `d10`) have stops on both days.

| Request | Stops | Tool calls | Seconds | Cost per person (`eval.mjs`, from the data) |
| ------- | ----- | ---------- | ------- | ------------------------------------------- |
| d01     | 6     | 5          | 28.994  | me 250,000                                  |
| d02     | 5     | 5          | 30.998  | me 120,000                                  |
| d03     | 5     | 6          | 36.287  | m1, m2, m3 180,000 each                     |
| d04     | 10    | 6          | 46.510  | m1–m4 200,000 each                          |
| d05     | 5     | 4          | 25.738  | me 430,000                                  |
| d06     | 5     | 5          | 32.042  | m1, m2 72,000 each                          |
| d07     | 6     | 5          | 27.477  | me 240,000                                  |
| d08     | 7     | 6          | 45.441  | m1–m5 85,000 each                           |
| d09     | 6     | 4          | 27.424  | me 148,000                                  |
| d10     | 11    | 7          | 38.396  | me 460,000                                  |
| d11     | 4     | 6          | 31.359  | m1, m2 258,000 each                         |
| d12     | 4     | 4          | 21.996  | me 0                                        |

`perPersonCost` in every plan equals the eval's own figure (no `COST_MISMATCH`), and every `toolCalls` equals its lines in the tool log (no `TOOL_COUNT_MISMATCH`).

## Cost of one plan

From the `usage` the API returned on each call (`usage` in each plan line; every call in the run log). The largest prompt was 27,184 tokens, so every call is in Haiku 5.5's lower tier, **$0.10 per million input tokens and $0.50 per million output tokens**:

718,903 input × $0.10/M + 79,806 output × $0.50/M = $0.0718903 + $0.0399030 = **$0.1117933** for 12 plans (76 model calls), so **$0.1117933 / 12 = $0.0093161 per plan**. That is about 50% more than the $0.0061 of the 2026-12-08 run: `search_places` now returns each place's menu and the travel minutes, and phase B's message carries the candidates' menus, so the prompts are longer while the tool calls are fewer.

## What a `PASS` does not say

The eval checks that a plan is valid, not that it is good (`travel-eval/README.md`). Not checked here: fit to interests, variety, or how full a day is. `d12` (one person, 100,000 VND, from District 5) spends nothing: every stop is a free religious site with its free entry, which is valid but leaves the budget unused. The held-out set may include rainy hours, which this dev set does not (its highest chance of rain is 59%).
