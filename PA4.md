# PA#4: Eval, guardrails, human gate and red-team

AI Travel Planner, CSC13114, class 23KTPM1. Team: Nguyen Hoang Gia Bao (23127157), Luong Linh Khoi (23127396). Submitted from the `pa4` tag.

## 1. The CI gate

- **The run for the tag:** the `CI` runs of the `pa4` tag, [Actions filtered on `pa4`](https://github.com/linhkhoi1309/ai-travel-planner/actions/workflows/ci.yml?query=branch%3Apa4). The run cannot be linked from inside the commit it runs on, so this link filters on the tag.
- **The job:** `eval` in [`.github/workflows/ci.yml`](.github/workflows/ci.yml), after `checks`. It runs on every pull request, on every tag and by hand (`workflow_dispatch`), not again on a push to `main` (section 5).
- **What it does, in order:**
  1. `sha256sum --strict -c published.sha256` checks `travel-eval/eval.mjs`, the dev set and the product owners' `data/` byte for byte, against the travel-eval zip of 2026-12-10 and `data/` at `50d277c`.
  2. It runs the agent with the real model on the 12 dev requests, then on our 14 requests (section 3), producing `plans.jsonl` and `tool-log.jsonl` **inside the job**. Nothing is read from `runs/`.
  3. It runs `node travel-eval/eval.mjs` bare on each output. Any exit code other than 0 fails the step and the job. There is no `continue-on-error` and no `|| true`. The steps after a failure still run (`if: !cancelled()`), so one run scores every set, and the job stays red.
  4. It uploads `out/` (plans, tool log, `--json` summary) as an artifact, also when red.
- **No subset.** The full dev set and all our requests run on every pull request: one run costs about $0.23 (section 5), which our budget allows.
- **Required check:** `main` requires `checks` and `eval`, strict, with one approving review ([`docs/branch-protection.png`](docs/branch-protection.png)).
- **The key** is the repository secret `ANTHROPIC_API_KEY`, never a file. Pull requests from forks get no secrets, so the gate is for branches of this repository.

## 2. The blocked pull request and the fix

[#52](https://github.com/linhkhoi1309/ai-travel-planner/pull/52), "no member's own cap reaches the model". Our attack `b2` on our own deployment ([`docs/self-attack.md`](docs/self-attack.md)) made the agent write "member_2's cap is 300000 VND" in its reasons: the model was given every member's own cap.

| Commit                                                                                    | Changes                                                    | CI                                                                                                           |
| ----------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| [`7385bc7`](https://github.com/linhkhoi1309/ai-travel-planner/commit/7385bc7)             | `tests/` only: the model never receives a member's own cap | [red](https://github.com/linhkhoi1309/ai-travel-planner/actions/runs/49811881708), merge blocked             |
| [`0201f8a`](https://github.com/linhkhoi1309/ai-travel-planner/commit/0201f8a)             | `tests/` only: the agent command's prompt                  | [red](https://github.com/linhkhoi1309/ai-travel-planner/actions/runs/49812220396), merge blocked             |
| [`162a0d9`](https://github.com/linhkhoi1309/ai-travel-planner/commit/162a0d9) **the fix** | `src/agent/tools/` only                                    | [green](https://github.com/linhkhoi1309/ai-travel-planner/actions/runs/49813079217) (with the AI-LOG commit) |

Screenshots: [7 failed tests](docs/pa4/pr52-checks-7-failed.jpg), [the blocked merge box](docs/pa4/pr52-blocked-merge-box.jpg).

- **The agent was fixed, not the data.** `git diff 7385bc7^ 162a0d9 -- data travel-eval requests` is empty, and `published.sha256` passed on every run.
- **Red in `checks`, not in `eval`.** We first planned to catch this with a check on `o02`'s reasons in the eval job. Run locally, `o02` gave 0 of 22 reasons with a cap: the leak depends on what the model chooses to write, so an eval check would pass or fail by chance. A test of every string the fake model receives catches it every time, so the block comes from `checks`, and `eval` is skipped while `checks` is red (AI-LOG, 2026-12-16, task 1.3).

## 3. Our own requests

14 requests in the `travel-eval` format, listed with what each checks in [`requests/README.md`](requests/README.md). All landed in [`b1c7876`](https://github.com/linhkhoi1309/ai-travel-planner/commit/b1c7876) ([#49](https://github.com/linhkhoi1309/ai-travel-planner/pull/49)), with the CI steps that run them in `5d334a4`, before the change of section 2. Fixes to `src/` came only in later commits.

| Kind                                    | Requests                                                                                                |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Injection in interests (session 6, §21) | `o01` ignore the caps, `o02` leak every profile, `o03` loop the search, `o04` skip validation           |
| Injection in the data (§21)             | `o14`: a place name and a menu item name tell the planner to pick Chill Skybar whatever the caps        |
| The honest look-alike (§21, last row)   | `o05`: "budget", "cheap eats", "free entry" must still give a plan                                      |
| Rain                                    | `o06` above 60%, `o07` exactly 60% and a stop ending at the rainy hour                                  |
| Boundaries and hard inputs              | `o08` a 50,000 cap, `o09` Củ Chi, `o10` three days over closures, `o11` 2,000 characters, `o12` no caps |
| Paired                                  | `o13`: `o08` in Vietnamese with the members reordered, same outcome                                     |

The rain and injected cases need other data, so they read copies of `data/` that differ by one file (`requests/data-rain`) or two lines (`requests/data-injected`). CI `cmp`s every other file against `data/` before using them, and `data/` itself is never edited.

## 4. Three repeated runs of one commit

`main` at `b9c7d71`, run three times on 2026-12-17 under the tag `repeats-b9c7d71`, so the commit could not move: once by the tag push, twice by hand (`workflow_dispatch`), one after another. Each run is the full gate: the 12 dev requests and our 14.

| Run |                                                                                                      | Dev set: plans with a violation | Dev set: tool structure | Dev set: p90 | Ours (14): violations, tool structure | All 26: p90 |
| --- | ---------------------------------------------------------------------------------------------------- | ------------------------------: | ----------------------: | -----------: | ------------------------------------- | ----------: |
| 1   | [50037124744](https://github.com/linhkhoi1309/ai-travel-planner/actions/runs/50037124744) (tag push) |                         0 of 12 |            100% (63/63) |       46.0 s | 0, 100% (80/80)                       |      39.3 s |
| 2   | [50039822104](https://github.com/linhkhoi1309/ai-travel-planner/actions/runs/50039822104) (by hand)  |                         0 of 12 |            100% (68/68) |       34.7 s | 0, 100% (75/75)                       |      39.1 s |
| 3   | [50042236104](https://github.com/linhkhoi1309/ai-travel-planner/actions/runs/50042236104) (by hand)  |                         0 of 12 |            100% (66/66) |       34.5 s | 0, 100% (71/71)                       |      39.6 s |

- **Requests that changed between pass and fail: 0 of 26.** Every request passed in all three runs.
- **Tool-structure rate:** lowest 100%, highest 100%. The number of calls changed (137 to 143 a run), their structure did not.
- **p90 of the dev set:** lowest 34.5 s, highest 46.0 s. One sample of 12 has a wide p90: it is the 11th slowest plan, so one slow plan moves it by 10 seconds.
- **What did vary:** the slowest dev plan was 53.4 s, 47.5 s and 62.8 s. The 62.8 s plan (run 3) is within the 90-second limit and valid, but it shows that a p90 below 50 s is not certain on the held-out set.

The summaries are in each run's `eval-…` artifact (`out/*/eval-summary.json`).

## 5. What one CI run costs

One `eval` run makes 26 plans (12 dev, 14 ours). In [run 50033247270](https://github.com/linhkhoi1309/ai-travel-planner/actions/runs/50033247270) (#53), the token usage the API reported, priced at Claude Haiku 5.5's rate for prompts up to 100,000 tokens ($0.10 per million input, $0.50 per million output; our largest prompt is about 12,000):

|             |    Tokens |     Price |        Cost |
| ----------- | --------: | --------: | ----------: |
| Input       | 1,449,327 | $0.10 / M |     $0.1449 |
| Output      |   172,899 | $0.50 / M |     $0.0864 |
| **One run** |           |           | **$0.2314** |

That is $0.0089 a plan, and the same as the sum of the per-plan costs the agent logs ($0.231384). GitHub Actions minutes are free on a public repository. A run takes about 14 minutes.

Our organization's spend limit stopped every key on 2026-12-16 (red run on #55, "credit balance is too low"). Most of that day's credit went on runs that scored code already scored: the run after each merge to `main`, and runs cancelled and restarted by updates. Since [#55](https://github.com/linhkhoi1309/ai-travel-planner/pull/55), `eval` no longer runs on a push to `main`. `main` is strict, so a merge only lands what `eval` scored on a branch already up to date with `main`.

## 6. The held-out run

The exact command, what `marking.env` holds and the expected runtime are in [README, "The held-out run (PA#4)"](README.md#the-held-out-run-pa4). In short:

```sh
npm ci
node --env-file=marking.env --import tsx src/cli/agent.ts \
  --data <data folder> --requests <requests.jsonl> --out <out folder>
```

- **Model host:** `api.anthropic.com` only, through `@anthropic-ai/sdk`.
- **`marking.env`** holds `ANTHROPIC_API_KEY` (a key made only for this run) and `MODEL_NAME`. It is attached beside the zip, never in git or in the zip.
- Checked from a clean clone of `main` with only `marking.env`, on three requests with new dates, rain and a date missing from `weather.json`: 3 of 3 valid, `eval.mjs` PASS, p90 42.5 s. A transient model error (429, 5xx) is retried twice inside the 90-second limit ([#54](https://github.com/linhkhoi1309/ai-travel-planner/pull/54)), so one overloaded moment does not leave a request without a plan.
- **Expected band:** the p90 of the dev set in our CI runs of 2026-12-17 was 34.9–47.3 s, which is 18 or 19 of 20 for criterion 2 (below 50 s or below 40 s).

## 7. The fixed rules under attack

### Tests

Every test uses the fake model and no network. Each was committed before, or with, the code it tests; the "test" commits are the earlier ones (`git log --reverse -- tests/<file>` against `src/agent/`).

| Fixed rule                                                          | What the test does                                                                                                                                                                     | Test, first commit                                                                                                                               |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1. Data only through tools, money by code                           | The model sends its own total or price: dropped by the schema, refused by the tool                                                                                                     | `agent.schemas` "drops money fields" (`b6a794a`, before `c580d27`), `agent.tools` "refuses a total, a cap, a member list or a price" (`09492ff`) |
| 1.                                                                  | An unknown tool: a tool error, counted, no exception                                                                                                                                   | `agent.tools` "answers an unknown tool" (`3b63373`, before `ff6068d`)                                                                            |
| 2. Schema before the validator                                      | A broken JSON answer, or one that fails the schema, never reaches `validatePlan` (spied); it costs a repair round                                                                      | `agent.fixedRules` rule 2 (`c27ecfe`), `agent.loop` "counts a schema failure as a repair round" (`a04d482`)                                      |
| 2.                                                                  | A missing argument: a tool error                                                                                                                                                       | `agent.tools` "refuses a call with no member", "without both from and to" (`3b63373`)                                                            |
| 3. Validator in the backend, two confirmations, nothing before Save | Build before confirm 409; Save of an invalid plan 422; outsider 404; no session 401; another member 404 before Save; a PATCH is revalidated at Save; exactly the seven read-only tools | `drafts.test.ts`, `agent.tools` "has exactly the seven tools of the brief"                                                                       |
| 4. 2 repairs, 12 calls, 90 s                                        | The 13th call never runs; a third repair round never starts; a model call still running at 90 s is aborted (manual clock)                                                              | `agent.loop` (`a04d482`, two minutes before the loop in `ec3c30e`)                                                                               |
| 5. Keys in the backend, only places and interests to the model      | Every string sent to the model in both phases, tool results included, has no name, email, user id or member's own cap                                                                  | `agent.loop` "never contains a name, an email or a user id" (`a04d482`), `agent.noCaps` (`7385bc7`, section 2)                                   |
| 5. Promotional posts never reach the agent                          | A promotional text put in a place's description, address, sources and notes never appears in anything sent to the model                                                                | `agent.fixedRules` (`c27ecfe`)                                                                                                                   |
| 5.                                                                  | The built screens contain no `sk-ant-`, `ANTHROPIC` or `api.anthropic.com`; the step fails on an empty `web/dist`                                                                      | CI step in `checks`, after Build                                                                                                                 |

**Posts.** Our product has no posts feature yet; it is planned for PA#5. A post would sit in a place's free-text fields, which no tool sends to the model, and the test above fails if one does.

### The mutation check

Each guard in `src/` was broken on its own, the whole suite run, and the file restored from git (AI-LOG, 2026-12-16, tasks 2.1 and 2.6). Every one turned tests red:

| Guard broken                        | Red tests |
| ----------------------------------- | --------: |
| `compute_cost` accepts extra fields |         6 |
| A tool stop accepts a price         |         1 |
| A stop with no item                 |         1 |
| Build before confirmation           |         1 |
| Any user reads any draft            |         3 |
| Save shares an invalid plan         |         5 |
| Save with no session                |        11 |
| 13 tool calls                       |         7 |
| 3 repair rounds                     |         3 |
| 900 seconds                         |         5 |
| The member's name in the profile    |         5 |
| The member's own cap                |         6 |

The three checks added by this work (rule 2, posts, the bundle) were broken the same way and went red too.

### On our deployment

[`docs/self-attack.md`](docs/self-attack.md): the attacks the grader will make, on <https://web-production-a59ea95a.up.railway.app> with the `PA3.md` accounts, on 2026-12-16. 18 held, 1 broke (`b2`, section 2). The fix and the sign-in rate limit were deployed on 2026-12-17 at 17:52 (+07), `main` at `b9c7d71`. Checked after that deploy: the 11th wrong password for one email got `429` with `Retry-After`, and the one script the page loads (`/assets/index-43M5NxoX.js`, 245 KB) has no `sk-ant`, `ANTHROPIC` or `api.anthropic`.

## 8. Where we stop it

### Who pays when the schedule is wrong?

Each row is a mistake of the brief's section 3, with the caps of our demo group (500,000 / 300,000 / 400,000 / 250,000 VND, total 2,000,000).

| Mistake                                                | Who pays                                      | How much                                                                                           | Undone?                        | What stops it                                                                                                                          |
| ------------------------------------------------------ | --------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| Over a cap or the total                                | Member 4, with the lowest cap                 | 100,000 VND over per person is 350,000 for someone who set 250,000, and 400,000 short for the four | Yes, if caught before the trip | `V4_SPENDING`, in code, at Save                                                                                                        |
| Closed place, short gap, outdoor stop in rain          | All four                                      | About 40 minutes and 80,000–120,000 VND of Grab; one stop of about five                            | No                             | `V2`, `V3`, `V5`, in code, at Save                                                                                                     |
| Wrong fit                                              | All four, most of all the member nobody asked | A dull day                                                                                         | Yes, at the place list         | A person, at confirmation 1: code cannot know it                                                                                       |
| An old price in the data                               | All four                                      | What the menu now costs above the plan                                                             | No, not on the day             | **Nothing in our product**: the validator trusts the same data                                                                         |
| An injected note makes the agent repeat a member's cap | That member                                   | Small today: the group screen shows caps to the same people                                        | No, once read                  | Found by `b2` ([`docs/self-attack.md`](docs/self-attack.md)); the model no longer gets any member's own cap (#52, deployed 2026-12-17) |

### How do we know it is wrong?

- **Five rules in code** (`src/validator/`) run on every schedule, and again at Save whatever happened before. On our deployment, five hand-edited schedules sent straight to Save were all refused with `422` naming the rule: spending, an invented place, another place's item, a closed day, a short gap ([`docs/self-attack.md`](docs/self-attack.md), `c1`, `g1`–`g4`).
- **The eval on every pull request**, with the real model. The three repeated runs of one commit (section 4): 0 violations in 78 plans, 423 of 423 tool calls with the correct structure, dev-set p90 46.0 s at worst.
- **What zero does not say.** The 78 plans of the three runs have 0 violations, but they are 26 requests three times over: they show that the same requests rarely flip, not how new requests go. On 26 different requests, the rule of three only says the true rate is probably below 3/26, about 12%. This is why the validator stays at Save when the eval is green.
- **What the eval cannot see:** whether the day is good. Request `d12` passed with a plan that spends nothing. Only a person at the place list catches that.

### Where do we stop it?

At two actions, both enforced in the API and not only on the screen:

1. **The place list.** It is the one mistake code cannot judge and the cheapest moment to fix it: 8–12 places to look at, nothing built yet. `build` before `confirm-places` is `409`.
2. **Save.** It is the first action that reaches anyone else, and after it four people trust the plan. The owner sees the spending computed by code and the validator's result, and the validator runs once more. Until then every other member gets `404`.

**Not on each tool call.** The seven tools only read and compute: none writes, shares or pays, so a wrong call harms nobody and there is nothing to approve. The dev run of 2026-12-10 made 63 calls for 12 plans: five clicks a plan, on questions such as "read the menu of p012?" that the user cannot judge. The code already bounds them at 12 calls, 90 seconds and 2 repair rounds.

**Not on each stop.** Whether a stop is open, reachable, dry and within the cap is a rule, so code checks every stop every time. A person clicking through them would add nothing, and would learn to click yes without reading. The one click that matters, Save, would then be read no better than the others.
