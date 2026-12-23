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

⚠ To fill from `/ops` after the runs.

| Id  | First  | Agent (s) | Manual (s) | Agent ÷ manual | Violations blocked (agent / manual) | Edits in the agent's schedule |
| --- | ------ | --------- | ---------- | -------------- | ----------------------------------- | ----------------------------- |
| m01 | agent  |           |            |                |                                     |                               |
| m02 | manual |           |            |                |                                     |                               |
| m03 | agent  |           |            |                |                                     |                               |
| m04 | manual |           |            |                |                                     |                               |
| m05 | agent  |           |            |                |                                     |                               |
| m06 | manual |           |            |                |                                     |                               |
| m07 | agent  |           |            |                |                                     |                               |
| m08 | manual |           |            |                |                                     |                               |
| m09 | agent  |           |            |                |                                     |                               |
| m10 | manual |           |            |                |                                     |                               |

**Median agent ÷ manual:** ⚠ — **verdict against ≤ 0.5:** ⚠

## Where the agent lost

⚠ At least one request where the agent was slower or needed more edits, and why.

## Raw events

⚠ The `plan.opened` … `plan.saved` lines of each of the 20 runs, as `/ops` shows them.

## How a grader's repeat shows up

⚠ Once `/ops` exists: search runs by time and mode; a grader's agent run and manual run each appear as a `plan.opened` … `plan.saved` pair under the account they used.
