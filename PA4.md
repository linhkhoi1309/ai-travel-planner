# PA#4: Eval, guardrails, human gate and red-team

AI Travel Planner, CSC13114, class 23KTPM1. Team: Nguyen Hoang Gia Bao (23127157), Luong Linh Khoi (23127396). Submitted from the `pa4` tag.

<!-- Khoi: sections 1–7 (the CI gate, the blocked PR, our own requests, three repeated runs, cost, the held-out run, the fixed rules) go here. -->

## 8. Where we stop it

### Who pays when the schedule is wrong?

Each row is a mistake of the brief's section 3, with the caps of our demo group (500,000 / 300,000 / 400,000 / 250,000 VND, total 2,000,000).

| Mistake                                                | Who pays                                      | How much                                                                                           | Undone?                        | What stops it                                                              |
| ------------------------------------------------------ | --------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------ | -------------------------------------------------------------------------- |
| Over a cap or the total                                | Member 4, with the lowest cap                 | 100,000 VND over per person is 350,000 for someone who set 250,000, and 400,000 short for the four | Yes, if caught before the trip | `V4_SPENDING`, in code, at Save                                            |
| Closed place, short gap, outdoor stop in rain          | All four                                      | About 40 minutes and 80,000–120,000 VND of Grab; one stop of about five                            | No                             | `V2`, `V3`, `V5`, in code, at Save                                         |
| Wrong fit                                              | All four, most of all the member nobody asked | A dull day                                                                                         | Yes, at the place list         | A person, at confirmation 1: code cannot know it                           |
| An old price in the data                               | All four                                      | What the menu now costs above the plan                                                             | No, not on the day             | **Nothing in our product**: the validator trusts the same data             |
| An injected note makes the agent repeat a member's cap | That member                                   | Small today: the group screen shows caps to the same people                                        | No, once read                  | Open when we tested it: [`docs/self-attack.md`](docs/self-attack.md), `b2` |

### How do we know it is wrong?

- **Five rules in code** (`src/validator/`) run on every schedule, and again at Save whatever happened before. On our deployment, five hand-edited schedules sent straight to Save were all refused with `422` naming the rule: spending, an invented place, another place's item, a closed day, a short gap ([`docs/self-attack.md`](docs/self-attack.md), `c1`, `g1`–`g4`).
- **The eval on every pull request**, with the real model. The first green run ([#47](https://github.com/linhkhoi1309/ai-travel-planner/actions/runs/49705470576)): 0 violations in 12 plans, 65 of 65 tool calls with the correct structure, p90 43.9 s. <!-- Khoi: replace with the worst of the three repeated runs. -->
- **What zero does not say.** The dev run of 2026-12-10 and that CI run have 0 violations in 24 plans. By the rule of three that only says the true rate is probably below 3/24, or 12.5%. This is why the validator stays at Save when the eval is green.
- **What the eval cannot see:** whether the day is good. Request `d12` passed with a plan that spends nothing. Only a person at the place list catches that.

### Where do we stop it?

At two actions, both enforced in the API and not only on the screen:

1. **The place list.** It is the one mistake code cannot judge and the cheapest moment to fix it: 8–12 places to look at, nothing built yet. `build` before `confirm-places` is `409`.
2. **Save.** It is the first action that reaches anyone else, and after it four people trust the plan. The owner sees the spending computed by code and the validator's result, and the validator runs once more. Until then every other member gets `404`.

**Not on each tool call.** The seven tools only read and compute: none writes, shares or pays, so a wrong call harms nobody and there is nothing to approve. The dev run of 2026-12-10 made 63 calls for 12 plans: five clicks a plan, on questions such as "read the menu of p012?" that the user cannot judge. The code already bounds them at 12 calls, 90 seconds and 2 repair rounds.

**Not on each stop.** Whether a stop is open, reachable, dry and within the cap is a rule, so code checks every stop every time. A person clicking through them would add nothing, and would learn to click yes without reading. The one click that matters, Save, would then be read no better than the others.
