# Deployment (Railway) and the checklist on the URL (task 3.4)

## Service

One Railway service from this GitHub repo, deployed on every push to `main`. `railway.json` sets the build (`npm install --include=dev && npm run build`; not `npm ci`, which tries to delete `node_modules` and fails on the builder's cached `node_modules/.vite` with `EBUSY`), the start (`npm start`) and the health check (`/health`).

| Variable              | Value                                                                         |
| --------------------- | ----------------------------------------------------------------------------- |
| `NODE_ENV`            | `production` (Secure cookie; refuses to start without `SESSION_SECRET`)       |
| `SESSION_SECRET`      | 32+ random characters, e.g. from `openssl rand -hex 32`                       |
| `DATABASE_PATH`       | `/data/app.db`, with a **volume mounted at `/data`** so data survives deploys |
| `RUN_LOG_DIR`         | `/data/logs/runs` (the run log of every agent run)                            |
| `ANTHROPIC_API_KEY`   | the key; a Railway variable only, never in the repo or a `VITE_` variable     |
| `MODEL_NAME`          | empty (defaults to `claude-haiku-5-5`)                                        |
| `DEMO_PASSWORD`       | the password of the four test accounts (also written in `PA3.md`)             |
| `DISCORD_WEBHOOK_URL` | where the alert posts (PA#5); empty = history in `/ops` only                  |
| `MODEL_SPEND_CAP_USD` | the month's model spend cap shown on the `/ops` dashboard (PA#5)              |

The accounts are seeded only when the demo group does not exist yet, so changing `DEMO_PASSWORD` after the first boot does **not** change their password: set it before the first deploy, or delete the volume's `app.db` and redeploy. `PA3.md` must show the password the accounts were seeded with.

Test accounts (seeded once at boot): `member1@atp-demo.test` … `member4@atp-demo.test`, group "PA3 demo group", total 2,000,000 VND, caps 500,000 / 300,000 / 400,000 / 250,000.

## Checklist on the URL

All items run on 2026-12-11 against the URL below, with the four test accounts of `PA3.md`. The search item was run again on 2026-12-15 with a query that tests the midday break; its line gives both results.

```sh
B=https://web-production-a59ea95a.up.railway.app
login() { curl -s -X POST $B/v1/auth/login -H 'content-type: application/json' \
  -d "{\"email\":\"member$1@atp-demo.test\",\"password\":\"$DEMO_PASSWORD\"}" | node -p 'JSON.parse(require("fs").readFileSync(0)).token'; }
T1=$(login 1); T2=$(login 2)
G=$(curl -s $B/v1/groups -H "authorization: Bearer $T1" | node -p 'JSON.parse(require("fs").readFileSync(0)).groups[0].id')
```

- [x] `curl $B/health` → `{"status":"ok"}`
- [x] Search: `curl "$B/v1/places?category=museum&district=Qu%E1%BA%ADn%201&price_level=2&open_weekday=tue&open_time=10:00"` lists `p002` (open 08:00–11:30 and 13:00–17:00); the same query at `open_time=12:30` does not, because of its midday break (checked on the URL on 2026-12-15: `p002, p003, p004` at 10:00, `p003, p004` at 12:30)
- [x] Detail with menu: `curl $B/v1/places/p001`
- [x] Invite: `curl -X POST $B/v1/groups/$G/invites -H "authorization: Bearer $T1"` → open `/join/<token>` with another account
- [x] Another member's cap → **403**: `curl -X PUT $B/v1/groups/$G/members/<member2 id>/spending-cap -H "authorization: Bearer $T1" -H 'content-type: application/json' -d '{"capVnd":100000}'`
- [x] In the browser as member 1: request → pin one place, remove one → confirm → review → Save. The pinned place is in the schedule and the removed one is not (2026-12-11: run through the same requests the screens send; 10 candidates, `p002` pinned and in the schedule, `p105` removed and absent, `build` before `confirm-places` → 409)
- [x] Before Save, as member 2: `curl $B/v1/drafts/<draftId> -H "authorization: Bearer $T2"` → **404**, and `curl $B/v1/groups/$G/plans -H "authorization: Bearer $T2"` → `{"plans":[]}`
- [x] Save twice → the same `planId`; member 2 now sees the plan in `/plans`
- [x] For each rule, `PATCH /v1/drafts/<id>` with a bad schedule, then `POST /v1/drafts/<id>/save` → **422** naming `V1_EXISTS` (invented place, invented item), `V2_OPENING_HOURS` (closed day), `V3_TRAVEL_TIME` (short gap), `V4_SPENDING` (an item above member 4's 250,000 cap), `V5_RAIN` (only if some hour in the next 7 days is above 60%; 2026-12-11: outdoor `p009` on 2026-12-13 at 14:00, 69% → 422 `V5_RAIN`)
- [x] Key not in the browser: download every `/assets/*.js` and `grep -c "sk-ant"` → 0
- [x] Footer credits OpenStreetMap, OSRM, Wikimedia Commons, Open-Meteo
