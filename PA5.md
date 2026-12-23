# PA#5: Final build, running and observed

AI Travel Planner, CSC13114, class 23KTPM1. Team: Nguyen Hoang Gia Bao (23127157), Luong Linh Khoi (23127396). Submitted from the `pa5` tag.

## 1. The deployment

- **URL:** <https://web-production-a59ea95a.up.railway.app> (Railway, HTTPS).
- **Version:** [`GET /version`](https://web-production-a59ea95a.up.railway.app/version) answers `{commit, startedAt}`; the footer of every page shows the same hash. It must be the commit of `pa5` (`git rev-parse pa5^{commit}`).
- **Accounts:** one per role in `ACCESS.md`, which is in the zip and never in git.

**Deploy**, with the Railway CLI linked to the project:

```sh
railway redeploy --service web --commit "$(git rev-parse 'pa5^{commit}')" --yes
curl -s https://web-production-a59ea95a.up.railway.app/version
```

**Go back to the previous release:** the same command with the commit of the older tag (`git rev-parse 'pa4^{commit}'`), or **Redeploy** on the older deployment in the Railway dashboard. Database migrations only add tables and columns, so older code runs on the newer database; nothing has to be undone.

**Configuration:**

| Environment | Where it lives                                                                                                             |
| ----------- | -------------------------------------------------------------------------------------------------------------------------- |
| Production  | Railway variables; the table is in [`docs/DEPLOY.md`](docs/DEPLOY.md). The database and run logs are on the volume `/data` |
| Local       | `.env`, never committed; [`.env.example`](.env.example) lists every variable                                               |
| CI          | the repository secret `ANTHROPIC_API_KEY`, for the `eval` job only                                                         |

## 2. The scope

All ten parts of the brief's section 4 are built. The product owners cut nothing for us.

| Part                 | Where to try it                                                                                                                                                   |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Places            | `/`, then a place: description, photos, map, menu with prices                                                                                                     |
| 2. Accounts          | Sign in, then **Profile** for the interests                                                                                                                       |
| 3. Your places       | On a place: **Want to go**, **Check in**, review (403 `no-checkin` before a check-in). **My places** has the map of visits                                        |
| 4. Groups            | **Groups**: invite link, group total, a cap per member                                                                                                            |
| 5. Weather, holidays | Plan for 1 January 2027: the form and the draft say it is a public holiday, and the agent is told. The validator refuses an outdoor stop when rain is above 60%   |
| 6. Both modes        | On a group: **Propose places** (agent) or **Build it myself** (manual). Same data, same validator at Save                                                         |
| 7. Editing together  | A saved plan, **Edit together**, from two accounts. The second save gets a 409 and a screen with both versions                                                    |
| 8. Report a problem  | **Report** on a stop of a saved plan. It is listed in **Reports**, with a link to the run, whose log shows a `plan.reported` line                                 |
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

**Alert** (`src/obs/alerts.ts`), checked every minute. It fires when the SLO fails with at least 3 plans in the hour, or on 2 or more model errors in 10 minutes. It posts to Discord and is kept in [`/ops/alerts`](https://web-production-a59ea95a.up.railway.app/ops/alerts).

TODO before the tag: the time the alert first fired, and why.

## 4. Documents

- Agent against manual mode: [`docs/manual-vs-agent.md`](docs/manual-vs-agent.md)
- Post-mortem: [`docs/postmortem/2026-12-17-model-spend-limit.md`](docs/postmortem/2026-12-17-model-spend-limit.md)
- Walkthrough recording: TODO before the tag: the link
