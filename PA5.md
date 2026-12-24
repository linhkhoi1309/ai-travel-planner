# PA#5: Final build, running and observed

AI Travel Planner, CSC13114, class 23KTPM1. Team: Nguyen Hoang Gia Bao (23127157), Luong Linh Khoi (23127396). Submitted from the `pa5` tag.

## 1. The deployment

- **URL:** <https://web-production-a59ea95a.up.railway.app> (Railway, HTTPS).
- **Version:** [`GET /version`](https://web-production-a59ea95a.up.railway.app/version) answers `{commit, startedAt}`; the footer of every page shows the same hash. It must be the commit of `pa5` (`git rev-parse pa5^{commit}`).
- **Accounts:** one per role in `ACCESS.md`, which is in the zip and never in git.

**Deploy**, with the Railway CLI linked to the project:

```sh
# Railway does not deploy main on its own here; deploy the tagged commit explicitly:
railway api 'mutation($s:String!,$e:String!,$c:String!){serviceInstanceDeploy(serviceId:$s,environmentId:$e,commitSha:$c)}' \n  --raw-var s=4884adef-7081-4182-816c-3b4b449e46b3 --raw-var e=235afa44-7d44-4107-8871-62be93c24464 \n  --raw-var c="$(git rev-parse 'pa5^{commit}')"
curl -s https://web-production-a59ea95a.up.railway.app/version
```

**Go back to the previous release:** the same mutation with the commit of the older tag (`git rev-parse 'pa4^{commit}'`), or **Redeploy** on the older deployment in the Railway dashboard. Database migrations only add tables and columns, so older code runs on the newer database; nothing has to be undone.

**Configuration:**

| Environment | Where it lives                                                                                                             |
| ----------- | -------------------------------------------------------------------------------------------------------------------------- |
| Production  | Railway variables; the table is in [`docs/DEPLOY.md`](docs/DEPLOY.md). The database and run logs are on the volume `/data` |
| Local       | `.env`, never committed; [`.env.example`](.env.example) lists every variable                                               |
| CI          | the repository secret `ANTHROPIC_API_KEY`, for the `eval` job only                                                         |

## 2. The scope

Nine of the ten parts of the brief's section 4 are in `pa5`. **Part 8 (report a problem) and the holiday half of part 5 are not**: they are built in [PR #60](https://github.com/linhkhoi1309/ai-travel-planner/pull/60), which our review sent back with changes (the report did not reach the run page, a holiday-note pattern that never matched) and which we could not fix and run through the eval before the tag. The product owners cut nothing; this is our own shortfall.

| Part                 | Where to try it                                                                                                                                                   |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Places            | `/`, then a place: description, photos, map, menu with prices                                                                                                     |
| 2. Accounts          | Sign in, then **Profile** for the interests                                                                                                                       |
| 3. Your places       | On a place: **Want to go**, **Check in**, review (403 `no-checkin` before a check-in). **My places** has the map of visits                                        |
| 4. Groups            | **Groups**: invite link, group total, a cap per member                                                                                                            |
| 5. Weather, holidays | Weather only: a draft shows the rain chance, and the validator refuses an outdoor stop when rain is above 60%. Holidays are in PR #60, not in `pa5`               |
| 6. Both modes        | On a group: **Propose places** (agent) or **Build it myself** (manual). Same data, same validator at Save                                                         |
| 7. Editing together  | A saved plan, **Edit together**, from two accounts. The second save gets a 409 and a screen with both versions                                                    |
| 8. Report a problem  | Not in `pa5` (PR #60)                                                                                                                                             |
| 9. Posts             | **Posts**: a moment from anyone, a promotion from the business account, approved by the admin in **Moderation**; likes and comments                               |
| 10. Companions       | **Companions**: opt in, match score, block, report. The model gets two interest lists only; if it fails, the score is the overlap of the lists and is labelled so |

**Rain:** December is the dry season in Ho Chi Minh City, so the live forecast may have no hour above 60% during marking. The rule can be seen on fixed weather in `requests/data-rain` (requests `o06`, `o07`), which the CI job `eval` runs, and in `tests/drafts.weather.test.ts`.

## 3. Logs, traces and metrics

Pages we built, at [`/ops`](https://web-production-a59ea95a.up.railway.app/ops), for the `observer` account (read-only) and the admin.

- **One run by one id:** `/ops/runs/<run id>` has every log line of the run and its trace: each model call (model, tokens, cost), each tool call (duration, well-formed or not), each repair round, and the validator run at Save.
- **Dashboard:** plans per hour, plan time p50 and p90, share of well-formed tool calls, repair rounds, saves the validator blocked, runs stopped by a limit, model errors, and this month's model spend against the cap. The spend is the deployment's own calls (agent and companion scores); CI's eval runs are not in it.
- **Plans:** `/ops/plans` lists each plan from opened to saved, in both modes.
- **What is never logged:** names, email addresses, passwords and keys (`src/obs/log.ts`; a test runs a whole plan and searches the output for them).

**SLO:** 90% of plans are built within 60 seconds, over a rolling hour. A plan's time is the agent's own time (propose and build), without the user's time between the confirmations. A failed plan is a miss.

**Alert** (`src/obs/alerts.ts`), checked every minute. It fires when the SLO fails with at least 3 plans in the hour, or on 2 or more model errors in 10 minutes. Each change is kept in [`/ops/alerts`](https://web-production-a59ea95a.up.railway.app/ops/alerts).

No Discord channel is set (`DISCORD_WEBHOOK_URL` is empty, logged as `alert.no_channel`), so the record is the alert history.

**The alert fired once, in a drill we caused on purpose.** No real failure happened after the alert went live (Dec 23, 21:58): the 10 agent plans of Dec 24 were all built and saved in 24–54 s, so the SLO held at 100%. To see it fire, on **2026-12-24 at 20:50:57 (+07)** we set `MODEL_NAME` on Railway to a model that does not exist and started two agent plans by hand. Both failed with a real 404 from the model API (`run_4b2191…` at 20:53:15, `run_fd5939…` at 20:53:20; propose answered 503). **The `model_errors` rule fired at 20:53:34** (alert 1). We removed the variable and redeployed at 20:58:36, and the alert **resolved at 21:03:37**. The log lines are in [`docs/evidence/alert-drill-2026-12-24.txt`](docs/evidence/alert-drill-2026-12-24.txt); `/ops/alerts` shows the same times. The SLO rule itself has not fired.

**Measured cost of one plan** (from the run logs, `costUsd` of propose + build, Haiku 5.5): median **$0.017** over the 10 agent plans of Dec 24 (from $0.010 to $0.047), $0.19 for all ten.

**Known gap:** the Railway Free plan puts the service to sleep when idle (`sleepApplication` cannot be turned off on Free). The first request after a sleep waits a few seconds, and the alert is only checked while the service is awake.

## 4. Documents

- Agent against manual mode: [`docs/manual-vs-agent.md`](docs/manual-vs-agent.md)
- Post-mortem: [`docs/postmortem/2026-12-17-model-spend-limit.md`](docs/postmortem/2026-12-17-model-spend-limit.md)
- Walkthrough recording (one take, after the tag, on the public URL): <https://drive.google.com/drive/folders/1p15K6uj6C7CQtbd6EoWez1UKibsSr2cx?usp=sharing>, the file `pa5-walkthrough.mp4` in that folder
