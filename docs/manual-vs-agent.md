# Agent against manual mode, on 10 requests

**Draft (Bao, 2026-12-20): the requests and the method are fixed here before any run, so they cannot be chosen after seeing the results. The results table is empty until the 20 runs are done on the deployment (PA#5 task 3.4), after manual mode and the `plan.*` events are deployed.**

The brief's fourth target (section 3): the agent gets to a saved schedule with no violations in **at most half** the time a person takes in manual mode.

## The requests

Our own requests, written for this comparison (not from the dev set), run in the app on the deployment. Ids `m01`–`m10`.

| Id  | Date                            | Hours       | Starting point | Group (budget)                                                                                    | Note given                     |
| --- | ------------------------------- | ----------- | -------------- | ------------------------------------------------------------------------------------------------- | ------------------------------ |
| m01 | Sat 2026-12-26                  | 09:00–17:00 | none           | PA3 demo group, 4 members, total 2,000,000; caps 500k / 300k / 400k / 250k, so 250,000 per person | —                              |
| m02 | Sat 2026-12-26                  | 14:00–21:00 | none           | Solo (member1), total 400,000                                                                     | "street food in the evening"   |
| m03 | Sun 2026-12-27                  | 08:00–13:00 | none           | PA3 demo group (250,000 per person)                                                               | "a museum, then lunch"         |
| m04 | Sun 2026-12-27                  | 16:00–22:00 | none           | Solo (member1), total 300,000                                                                     | "a view at sunset"             |
| m05 | Mon 2026-12-28                  | 09:00–18:00 | none           | PA3 demo group (250,000 per person)                                                               | "many museums close on Monday" |
| m06 | Tue 2026-12-29                  | 10:00–16:00 | none           | Solo (member1), total 150,000                                                                     | "cheap and indoor"             |
| m07 | Wed 2026-12-30                  | 08:00–12:00 | none           | PA3 demo group (250,000 per person)                                                               | —                              |
| m08 | Wed 2026-12-30                  | 13:00–20:00 | none           | Solo (member1), total 500,000                                                                     | "art and coffee"               |
| m09 | Thu 2026-12-31                  | 15:00–23:00 | none           | PA3 demo group (250,000 per person)                                                               | "New Year's Eve"               |
| m10 | Fri 2027-01-01 (public holiday) | 09:00–17:00 | none           | Solo (member1), total 400,000                                                                     | —                              |

- **Starting point:** the app's request form has none (only the agent command takes a `startingPoint`); the day starts at the first stop, in both modes.
- **Weather:** the deployment uses the live forecast. December is the dry season in Ho Chi Minh City, so we cannot promise a rainy afternoon; if one of these afternoons has an hour above 60%, the table says so. Dates past the 7-day forecast have no rain check, in both modes alike. m10 is a public holiday (part 5).
- **Same data and validator:** both modes build a draft and save it through `POST /v1/drafts/:id/save`, which runs the same validator (V1–V5).

## Method

- **Person:** Nguyen Hoang Gia Bao, as `member1@atp-demo.test`, on the deployment, in one session per request. ⚠ Say per request whether he had seen it before (he wrote these requests, so he has seen all of them; the table records whether he had _planned_ it before).
- **Order:** odd ids agent first, even ids manual first, so that the second run does not always benefit from the first.
- **Times:** from our own events, not a stopwatch: `plan.opened` (the request is opened, in either mode) to `plan.saved` (Save accepted), with the same run id, read from `/ops`. The raw event lines of every run are pasted below the table.
- **Per request:** both times, the violations the validator blocked on the way (each refused Check or Save counts its violations), and the number of edits made in the agent's schedule before Save (`plan.edit` events).
- **Result:** the median of agent time ÷ manual time over the 10 requests, and whether it is at most 0.5.

## Results

**Run on 2026-12-24, 19:22:10–19:29:33 (+07), on the deployment (`9ffeae3`), by Khoi as `member1`** (the method above named Bao; Khoi ran them instead). Times are `plan.opened` → `plan.saved` from our own events (`seconds` in `plan.saved`); the raw lines are in [`docs/evidence/timed-runs-2026-12-24.txt`](evidence/timed-runs-2026-12-24.txt). Group 1 is the PA3 demo group, group 5 the solo group.

| Id  | First  | Agent (s) | Manual (s) | Agent ÷ manual | Violations blocked (agent / manual) | Edits in the agent's schedule |
| --- | ------ | --------- | ---------- | -------------- | ----------------------------------- | ----------------------------- |
| m01 | agent  | 31.9      | 5.2        | 6.1            | 0 / 0                               | 0                             |
| m02 | manual | 38.1      | 5.1        | 7.5            | 0 / 0                               | 0                             |
| m03 | agent  | 23.8      | 3.6        | 6.6            | 0 / 0                               | 0                             |
| m04 | manual | 28.7      | 3.9        | 7.3            | 0 / 0                               | 0                             |
| m05 | agent  | 39.3      | 5.3        | 7.4            | 0 / 0                               | 0                             |
| m06 | manual | 33.9      | 3.9        | 8.7            | 0 / 0                               | 0                             |
| m07 | agent  | 36.8      | 4.0        | 9.3            | 0 / 0                               | 0                             |
| m08 | manual | 54.5      | 4.9        | 11.0           | 0 / 0                               | 0                             |
| m09 | agent  | 33.1      | 4.4        | 7.4            | 0 / 0                               | 0                             |
| m10 | manual | 26.4      | 4.5        | 5.8            | 0 / 0                               | 0                             |

**Median agent ÷ manual: 7.4. Verdict against ≤ 0.5: not met on these numbers, and these numbers cannot decide it.**

**Read this before the table.** The logs show a pace no person reading the screens keeps:

- each manual plan (3–4 stops, times, items, Save) took 3.6–5.3 s, with the edits about 1 s apart;
- in the agent runs, the candidates were confirmed 1–2 s after they appeared and the schedule was saved under 1 s after it appeared;
- the next request was opened about 2.5 s after each Save, and all 20 sessions took 7 min 23 s.

So the manual times are not a person's planning time, and the agent times are almost only the model's own time (propose 14–37 s, build 7–19 s). We report what the events measured rather than replace them with numbers we cannot show. What the runs do show: both modes end in a Save the same validator accepted, no violation was blocked in either mode, and no agent schedule needed an edit. A fair verdict needs the same 10 requests timed at a person's pace; we did not manage that before the deadline.

We also cannot show from the logs that each session used the request of its row: `plan.opened` does not log the date or hours.

## Where the agent lost

On time, in every request: the agent's floor is the model's time, 24–54 s here (m08 the slowest, 54.5 s: propose alone took 37 s, with no repair round), while these manual sessions took about 4 s. In a person-paced run the manual side would take minutes, so this says more about how the runs were made than about the agent.

## How the grader's repeat shows up

`/ops/plans` lists every session with its mode, start, end and seconds; `/ops/runs` finds the agent run by time. A repeat in both modes appears as two new rows there.

## Raw events

[`docs/evidence/timed-runs-2026-12-24.txt`](evidence/timed-runs-2026-12-24.txt): every `plan.opened`, `plan.edit`, `plan.validate`, `plan.saved` and agent phase line of the 20 sessions, with user ids masked.
