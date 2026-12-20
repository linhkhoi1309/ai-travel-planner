# Post-mortem: the model spend limit refused every call (2026-12-17)

A real incident, not a rehearsal. **Draft by Bao (2026-12-20); the items marked ⚠ wait for the Railway log export and Khoi's check of the Console, and must be filled in or removed before the `pa5` tag.**

All times are Asia/Ho_Chi_Minh (UTC+7). Evidence files are in [`evidence/`](evidence/).

## 1. Summary

On 2026-12-17 from 00:32 the Anthropic API refused every call from our organization: its monthly spend limit ($5) was used up, mostly by 17 eval runs in CI on 2026-12-16. The eval of PR #55 went red with empty plans, and the deployed agent could not plan either, until Khoi raised the limit to $10 later that day; the same eval then passed unchanged at 16:55.

## 2. Impact

- **CI:** one eval run failed (run 49858527413, attempt 1): 9 of 14 own requests (`o06`–`o14`) got no plan, so `eval.mjs` reported `EMPTY_DAY` violations, and the merge of #55 waited about 16 hours. The dev-set part (`d01`–`d12`) had finished before the limit, all 12 valid.
- **Production:** the deployment uses a key of the same organization, so from 00:32 every propose and build would have answered 503 `agent-unavailable` (the code at the time maps a model error to 503 and deletes the half-made draft, see `src/routes/drafts.ts`, `modelFailed`). Search, groups, caps and saved plans did not use the model and kept working.
  - ⚠ How many plan requests reached production in the window, and from whom (demo accounts or the red team): read from the Railway logs (`agent: model call failed` lines).
- **No group ever saw a wrong schedule:** a failed run saves nothing, and Save always runs the validator; the failure mode was "no plan", never "a bad plan".
- **Duration:** from 00:32:54 (first refused call) until the limit was raised. ⚠ The exact time of the raise is in the Console's audit log; the latest it can be is 16:41:40, when the re-run started and passed. So at most 16 h 09 min.

## 3. Timeline

| Time (+07)               | Event                                                                                                                                                                                                                                                         | Evidence                                                                                                              |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| 2026-12-16 19:53 – 22:07 | 16 eval runs complete (about $0.23 each, PA4.md); 5 of them on pushes to `main`, re-scoring code a pull request had already scored                                                                                                                            | [`evidence/eval-jobs-2026-12-16-17.txt`](evidence/eval-jobs-2026-12-16-17.txt) (runs 49705470576 … 49825347850)       |
| 2026-12-17 00:22:23      | Commit `f6f6acc` "ci: no eval run on a push to main" on `test/fixed-rules` (#55), to stop the repeated runs                                                                                                                                                   | `git show f6f6acc`                                                                                                    |
| 00:23:47                 | CI run 49858527413 (attempt 1) starts on `f6f6acc`; `checks` passes, `eval` starts at 00:24:23                                                                                                                                                                | [`evidence/run-49858527413-attempt1.json`](evidence/run-49858527413-attempt1.json)                                    |
| 00:24:53 – 00:31         | Dev set `d01`–`d12`: all valid                                                                                                                                                                                                                                | [`evidence/run-49858527413-attempt1-failed.log`](evidence/run-49858527413-attempt1-failed.log), lines 204–215         |
| 00:32:54                 | First refused call, in the middle of `o08`: `400 Your credit balance is too low to access the Anthropic API` (`req_011Ci5oebemgAdhcn3ftu3tb`)                                                                                                                 | same log, line 283                                                                                                    |
| 00:32:55 – 00:32:57      | Every later request refused in 0.1 s; `eval.mjs` FAIL on our own requests (6 plans), the rain copy (2) and the injected copy (1)                                                                                                                              | same log, lines 284–434                                                                                               |
| 00:33:00                 | `eval` job ends `failure`; #55 cannot merge                                                                                                                                                                                                                   | attempt 1 JSON, `updated_at`                                                                                          |
| 2026-12-17, ⚠ time       | Khoi reads the red run, then the Console: $5.00 of credit left, but the organization's monthly spend limit of $5 at 100%, which blocks every key until next month whatever the balance. Raises it to $10; one 5-token call with the marking key answers again | AI-LOG.md, entry "2026-12-17 — the merge queue, the repeated runs and PA4.md"; ⚠ Console screenshot or audit-log line |
| 16:41:40                 | Attempt 2 of the same run, same commit                                                                                                                                                                                                                        | [`evidence/run-49858527413-attempt2.json`](evidence/run-49858527413-attempt2.json)                                    |
| 16:55:33                 | Attempt 2 `success`                                                                                                                                                                                                                                           | same file                                                                                                             |
| 16:56:54                 | #55 merged (`05d665d`), with `f6f6acc`                                                                                                                                                                                                                        | `git log --merges`                                                                                                    |
| 17:19 – 17:51            | #54, #51, #53 merged one at a time; `main` at `b9c7d71`                                                                                                                                                                                                       | `git log`                                                                                                             |
| ⚠ time                   | `b9c7d71` deployed on Railway with `railway redeploy --commit`                                                                                                                                                                                                | ⚠ Railway deployment list                                                                                             |

## 4. Detection

- **How:** a person noticed the red eval of #55 the next day. Nothing told us that the limit was close or that production was refusing plans.
- **How long after the start:** ⚠ the time Khoi first opened the red run, at most 16 h after 00:32 (the re-run at 16:41 bounds it).
- **What misled us:** the API's message says "credit balance is too low" while $5 of credit was left; the cause was the spend limit. And `eval.mjs` reported the failure as plan violations (`EMPTY_DAY`), not as a model error; the real error was only in the agent command's own lines above the summary.
- **Would our PA#5 alert catch it today?** Yes, if it is deployed as planned: the alert fires on 2 or more model errors in 10 minutes, and the dashboard shows model spend against the cap. ⚠ Confirm once PR D (observability) is deployed, and link the alert rule here.

## 5. Root cause

1. **Why did every call fail?** The organization's monthly spend limit was reached. Anthropic then refuses every key of the organization, until the limit is raised or the month ends (AI-LOG 2026-12-17).
2. **Why was it reached?** The limit was $5, set in PA#2 when only a few local runs used the key (AI-LOG, "set a spend limit on the model API key"). In PA#4 the eval gate ran the agent on the dev set and our own requests on every pull request and on every push to `main`: 16 runs in about two hours on 2026-12-16, at about $0.23 each, on top of the month's earlier runs. The run that hit the limit was the 17th that evening.
3. **Why so many runs?** A push to `main` re-ran the eval on code its pull request had already scored (`main` is strict, so nothing new was tested); 5 of the 16 were such runs. Every update of a branch from `main` also re-ran it.
4. **Why did nobody see it coming?** One key, one organization, one limit served CI and production, and nothing measured spend against the limit: not CI, not the server, not a Console alert.
5. **Why did it look like an agent bug?** The agent command writes a plan with 0 stops when the model fails, and `eval.mjs` scores that as `EMPTY_DAY`; the refusal was only in the log.

## 6. Fix

- **The limit:** raised from $5 to $10 in the Console by Khoi on 2026-12-17 (no commit; AI-LOG 2026-12-17). Checked by a 5-token call, then by re-running the same eval on the same commit: attempt 2 passed at 16:55:33 (run 49858527413).
- **Less spend:** `f6f6acc` "ci: no eval run on a push to main" (merged with #55, `05d665d`). Checked: after it, the pushes to `main` on 2026-12-17 show the `eval` job as `skipped` (runs 50025936037, 50030151352, 50033109996, 50035743089 in [`evidence/eval-jobs-2026-12-16-17.txt`](evidence/eval-jobs-2026-12-16-17.txt)).
- **Related, not this fix:** #54 retries a 429 or 529 twice. A 400 from the spend limit is not retried, and should not be.

## 7. Follow-up

| #   | Action                                                                                                                                               | Owner      | Status                                                                 |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | ---------------------------------------------------------------------- |
| 1   | Raise the monthly spend limit to $10                                                                                                                 | Khoi       | ✅ Done 2026-12-17 (AI-LOG)                                            |
| 2   | No eval on a push to `main`                                                                                                                          | Khoi       | ✅ Done, `f6f6acc` in #55                                              |
| 3   | **Detection:** an alert on 2+ model errors in 10 minutes, and a model-spend-vs-cap panel on the dashboard                                            | Khoi       | ⬜ PA#5 PR D (observability). ⚠ Link the PR and the alert's first fire |
| 4   | Budget the marking window (Dec 25–31): raise the limit to cover the grader's runs and companions scores, and record the cap in `MODEL_SPEND_CAP_USD` | Khoi + Bao | ⬜ Open                                                                |
| 5   | Separate CI from production: a second workspace with its own spend limit for CI, so CI can never lock the deployment                                 | Khoi       | ⬜ Open                                                                |
| 6   | Make the agent command say "model refused" on a failed request instead of leaving only an empty plan                                                 | Bao        | ⬜ Open                                                                |
