# Express Idempotency

Demo of idempotent background email-sending: an "upgrade to premium" offer that goes out exactly once per free user, even though the producer fires repeatedly and the queue retries on failure.

## Scenario

The product is an online invitation-maker. Most users land on the free plan; a fraction will convert to premium. We want to nudge free users with a single "upgrade" email — but the timing matters:

- **Too early** (day 0–6): user is still exploring; the email feels pushy.
- **Sweet spot** (day 7–9): user has stuck around long enough to be a real lead.
- **Too late** (day 10+): the moment has passed.

So we run a job every 12 hours, query free users whose `created_at` falls inside `[now-10d, now-7d)`, and send the offer. Each user falls into that window for ~3 days, and the cron fires 2×/day, so a single user is naturally scanned ~6 times. Each scan must not re-send. Worker crashes/retries must not re-send. A restart of Redis or the app must not re-send.

The dedup record is a single Redis key per user with a 1-week TTL. Set it **only when the send succeeds**; check it before sending. If the mock-send fails the key stays unset, so the next cron run finds the user again and retries. The TTL outlives the 3-day scan window with margin, so a successfully-sent flag always exists while the user is still in scope.

### Flow

```
   ┌─────────┐
   │ user    │  POST /register  (plan=free)
   │ signs   │ ─────────────────────────────►  users table
   │ up      │                                      │
   └─────────┘                                      │
                                                    │  ...time passes...
                                                    ▼
                              ┌──────────────────────────────────┐
   every 12h ────────────────►│ cron job (BullMQ scheduler)      │
                              │                                  │
                              │  SELECT id FROM users            │
                              │  WHERE plan='free'               │
                              │    AND created_at IN [10d, 7d)   │
                              └───────────────┬──────────────────┘
                                              │  for each candidate
                                              ▼
                              ┌──────────────────────────────────┐
                              │ EXISTS  offer:sent:<userId> ?    │
                              │                                  │
                              │   yes ─► skip (already sent)     │
                              │   no  ─► send email              │
                              │            success ─► SET key    │
                              │                       EX 604800  │
                              │            failure ─► no SET     │
                              │                       (retry on  │
                              │                        next run) │
                              └──────────────────────────────────┘
```

The fan-out is small and the work per user is tiny (one Redis check, one mock-send, one Redis set) so the entire scan fits in a single BullMQ job — no per-user job fan-out. The 12h cadence and 3-day window do all the "spread" work.

## Stack

- **Runtime:** Bun + TypeScript (provided by a Nix flake)
- **Web:** Express + zod
- **Queue:** BullMQ on Redis (one queue, one cron scheduler)
- **DB:** MySQL via Drizzle ORM (just `users`)
- **Dashboard:** bull-board at `/admin/queues`
- **Infra:** docker-compose (Redis + MySQL)
- **Single process:** server and worker run together — targets a 1-core box.

## Quickstart

```bash
direnv allow            # or: nix develop
bun install
bun run setup           # creates .env, starts docker, migrates, seeds (faker, 15 users)
bun run dev             # express + worker + scheduler — single process
```

Dashboard: <http://localhost:3000/admin/queues>

`setup` is one-shot and safe to re-run.

## Endpoints

```bash
# Register a new free user (the cron picks them up after 7 days)
curl -X POST localhost:3000/register \
  -H 'content-type: application/json' \
  -d '{"email":"new@x.com","name":"New","plan":"free"}'

# Fire the cron job immediately (don't wait 12h)
curl -X POST localhost:3000/admin/run-offers

# Health
curl localhost:3000/healthz
```

Run `/admin/run-offers` once and the server log shows something like:

```
🔎 run (manual): 3 free user(s) in window
📧 sent offer email to user 6 (post_signup_premium)
✗ failed to send to user 8 — will retry next run
📧 sent offer email to user 11 (post_signup_premium)
   → sent: 2, skipped: 0, failed: 1
```

The mock-send fails ~30% of the time (`MOCK_SEND_FAILURE_RATE`). Failed users get no Redis flag, so the next run retries them. Run it again immediately:

```
🔎 run (manual): 3 free user(s) in window
📧 sent offer email to user 8 (post_signup_premium)
   → sent: 1, skipped: 2, failed: 0
```

Users 6 and 11 are skipped (flag set last run). User 8 retried and succeeded. Keep hitting it until everyone is `skipped`.

## Configuration

Defaults live in `src/offers/types.ts`:

| Constant                 | Value            | Meaning                                      |
| ------------------------ | ---------------- | -------------------------------------------- |
| `SCAN_WINDOW_START_DAYS` | 10               | older bound — users registered ≤ 10 days ago |
| `SCAN_WINDOW_END_DAYS`   | 7                | newer bound — users registered ≥ 7 days ago  |
| `SENT_FLAG_TTL_SECONDS`  | 604800 (7d)      | Redis flag lifetime                          |
| `RUN_INTERVAL_MS`        | 12 × 3600 × 1000 | cron interval (`src/queue/offerQueue.ts`)    |
| `MOCK_SEND_FAILURE_RATE` | 0.3              | mock-send failure probability (`src/services/offerService.ts`) — set to 0 to disable |

DB + Redis hosts come from `.env` (copied from `.env.example` on first `bun run setup`).

## Inspect state

```bash
# Users
docker compose exec mysql mysql -uapp -papp idempotency_demo \
  -e "SELECT id, email, plan, created_at FROM users ORDER BY id;"

# All sent flags Redis currently holds
docker compose exec redis redis-cli KEYS 'offer:sent:*'

# Clear a single flag to force a re-send for that user
docker compose exec redis redis-cli DEL offer:sent:post_signup_premium:6
```

## Layout

```
src/
├── env.ts                          # zod-parsed env
├── server.ts                       # express + worker + scheduler (single process)
├── controllers/
│   ├── userController.ts           # POST /register
│   └── adminController.ts          # POST /admin/run-offers, /healthz
├── services/
│   └── offerService.ts             # cron orchestration (scan → per-user dedup → send)
├── repositories/
│   ├── userRepository.ts           # users table queries
│   └── sentFlagRepository.ts       # Redis "already sent" flag
├── queue/
│   ├── redis.ts                    # ioredis connection
│   └── offerQueue.ts               # offers queue + 12h scheduler + manual enqueue
├── offers/
│   └── types.ts                    # OfferJob, OFFER_KIND, window/TTL constants
├── db/
│   ├── client.ts                   # drizzle(mysql2) singleton
│   ├── schema.ts                   # users (the only table)
│   └── seed.ts                     # 15 faker users, spread across 0–14 days ago
└── scripts/
    └── bootstrap.ts                # bun run setup
```

Conventional 3-tier:

- **Controller** — HTTP in / HTTP out. No business rules.
- **Service** — orchestration. Owns the cron flow and the dedup decision.
- **Repository** — data access. Each repo owns one resource (MySQL table or Redis namespace).
