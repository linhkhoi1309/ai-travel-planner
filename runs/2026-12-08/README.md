# Agent command run, 2026-12-08

One real run of the agent command (task 3.2) on six requests of our own, because `travel-eval/` (its dev requests and `eval.mjs`) had not been published.

```sh
npm run agent -- --data data/ --requests requests/our-requests.jsonl --weather requests/weather.ours.json --out runs/2026-12-08/
```

| Input / output                                                     | sha256                                                                                                             |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| [`requests/our-requests.jsonl`](../../requests/our-requests.jsonl) | `d50b29799aa53151f6e46a3e8b5a36f48f24eb6f6f22e07c91d18ff3cbf3203e`                                                 |
| [`requests/weather.ours.json`](../../requests/weather.ours.json)   | `851ebc0278fe266f051b9be3cc701f5592f6888332435a18e44c3d33e127c9ef`                                                 |
| `data/` (the earlier `atp-data-export`, replaced on Dec 10)        | `places.json` `b2ef9a68…`, `menu_items.json` `39614f40…`, `travel_time_matrix.json` `9a00dd2c…` (commit `c5ec4a5`) |
| [`plans.jsonl`](plans.jsonl) (6 lines, one per request)            | `970170e6c6d5d2e57fb82446a73c1b338a678e216abf55a3728b00fd21b28df1`                                                 |
| [`tool-log.jsonl`](tool-log.jsonl) (42 lines, one per tool call)   | `29b96d0faabe605112e947ab67fe50c1a7bede8b0de59c88ab7f4531556270af`                                                 |

Model `claude-haiku-5-5`. The weather file is made up for this run, not a real forecast: 2026-12-13 has a rainy afternoon (above 60% from 13:00 to 16:59), so the rain rule is exercised.

## Result

**`eval.mjs`: not run, because it has not been published.** The command printed:

| Request              | What it tests                                                     | Stops | Valid | Limit | Tool calls | Seconds | Cost (USD) |
| -------------------- | ----------------------------------------------------------------- | ----- | ----- | ----- | ---------- | ------- | ---------- |
| `r01-group4-caps`    | 4 members, caps 500k / 300k / 400k / 250k, total 2,000,000        | 6     | yes   | none  | 7          | 28.3    | 0.0065417  |
| `r02-monday-museums` | a Monday, museums and galleries wanted (7 places close on Monday) | 4     | yes   | none  | 7          | 21.8    | 0.0052251  |
| `r03-rainy-outdoor`  | open-air places wanted on the rainy Sunday                        | 6     | yes   | none  | 7          | 26.6    | 0.0060864  |
| `r04-solo-amount`    | one person with an amount of 250,000, no group                    | 6     | yes   | none  | 7          | 23.5    | 0.0067350  |
| `r05-tight-evening`  | an evening, caps 150k / 120k / 200k, total 400,000                | 4     | yes   | none  | 7          | 20.8    | 0.0063050  |
| `r06-visited`        | members who have visited p015, p016, p017, p037                   | 5     | yes   | none  | 7          | 22.1    | 0.0065231  |

6 of 6 valid, no limit reached and no repair round. Total $0.037416 for 227,333 input and 29,366 output tokens, **$0.006236 per plan** on average (the README's estimate is $0.0061).

## What we checked by hand

The run was rechecked outside the agent, by loading the files and running the validator again with the same data and weather:

- Every plan's `toolCalls` equals its lines in `tool-log.jsonl`, and every plan is still valid.
- `r02`: none of the seven places closed on Monday appears.
- `r03`: the outdoor stops leave a gap from 12:30 to 17:25, around the rainy hours.
- `r05`: 35,000 VND per person, under the lowest cap of 120,000.
- `r06`: no stop is a place a member has visited.

What the rules do not catch: several plans end well before the requested end (`r01` stops at 16:45 of 08:00–21:00) or have no meal although "food" is an interest. They are valid, but not the best day out; prompt work for PA#4.
