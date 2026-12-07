# Plan: #19 Rate-limit restoration and login requests

## Context

`POST /api/restorations` (#11) starts paid Replicate jobs, and nothing limits how many. This has to land before uploads (#8) let real visitors create photos. Weiyi is working on #8, #13 and #14. #19 doesn't depend on any of them.

**Acceptance criteria (issue #19, PRD FR-2 and FR-7, CLAUDE.md Do's)**

1. At most 10 restorations per user or IP per hour. Extra requests return 429 with a clear message.
2. At most 5 failed login attempts per email per 15 minutes.
3. Limits are enforced server-side and covered by tests.

**Explore findings**

- There's no login route yet (#15), so criterion 2 can't be wired into a route here. This PR builds and tests the login limiter (consume before the password check, refund on success). #15 calls it. The #15 issue gets a comment naming the two calls.
- There's no rate-limit store. Small scale (about 20 users, PRD §8) doesn't justify a new service like Upstash, so the limits live in Postgres. No new dependency.
- **Visitors are limited by IP.** A visitor can reset the visitor cookie by clearing it, so a per-cookie limit would be easy to dodge.
- **Which IP header:**
  - Vercel's request-headers docs say Vercel overwrites `x-forwarded-for` "to prevent IP spoofing".
  - The same page says `x-vercel-forwarded-for` is identical but, unlike `x-forwarded-for`, can't be overwritten by a proxy in front of Vercel. That's the one I'll read.
  - Outside Vercel (local dev or tests) the header is missing, and those requests share one "unknown" bucket.
- **Account users** (once #15 lands) are limited by user id.
- **Privacy:** IPs and emails are personal data (PRD §8, CLAUDE.md Don'ts). The table stores only an HMAC-SHA256 of the key, made with `SESSION_SECRET` in a `server-only` module. Raw IPs and emails are never stored or logged.
- **The driver** (`neon-http`) has no interactive transactions, so the limit check has to be one atomic statement.

## Approach

1. **Migration `0008` (generated):** a `rate_limits` table.
   - Columns: `bucket` (enum `restorations` or `login`), `key_hash text`, `hits timestamptz[]` (only timestamps inside the window, at most `limit` of them), and `updated_at`.
   - Primary key on `(bucket, key_hash)`.
2. **Domain (`src/lib/domain/rate-limits.ts`, pure):**
   - `RATE_LIMITS = { restorations: { limit: 10, windowMs: 1h }, login: { limit: 5, windowMs: 15m } }`
   - `retryAfterSeconds(hitsInWindow, now, rule)`
   - `restorationLimitMessage(retryAfterSeconds)`, which says "Try again in N minutes".
3. **Sliding-window store (`src/lib/db/rate-limits.ts`):**
   - `consumeRateLimit(db, bucket, keyHash, now)` runs one `INSERT … ON CONFLICT (bucket, key_hash) DO UPDATE SET hits = <in-window hits> || now WHERE <count of in-window hits> < limit RETURNING hits`.
   - `ON CONFLICT DO UPDATE` locks the row and re-checks the `WHERE` against the latest version. So concurrent requests can't both take the last slot, and there's no fixed-window burst at the hour boundary.
   - If no row comes back, the request is limited, and a follow-up read gives the retry-after.
   - `refundRateLimit(db, bucket, keyHash, hitAt)` removes one hit. Login uses it on success, so only failures count.
4. **Keys (`src/lib/rate-limit/`, `server-only`):**
   - `clientIp(request)` reads `x-vercel-forwarded-for`, taking the first entry, and falls back to `"unknown"`.
   - `rateLimitKey(parts)` is an HMAC with `SESSION_SECRET`.
   - `restorationLimitKey(owner, request)` uses `user:<id>` for users and `ip:<ip>` for visitors.
   - `loginLimitKey(email)` uses the trimmed, lowercased email.
5. **Restoration route:**
   - In `postRestoration`, the limit is consumed after validation, the owner check and the photo ownership lookup, and before any row or provider call.
   - Invalid requests and other people's photos don't use up the quota. A retry (a new row) does, because it's another paid job.
   - When limited: 429 with `{ error: { code: "rate_limited", message } }` and `Retry-After`.
   - `startRestoration` gains a `checkLimit` callback that runs after `findOwnedPhoto`, so the order is a single tested path.
6. **Login limiter (for #15):**
   - `beginLoginAttempt(db, email, now)` returns `{ ok: true, attempt }` or `{ ok: false, retryAfterSeconds }`.
   - `loginSucceeded(db, attempt)` refunds the hit.
   - It consumes before the slow bcrypt check, so 100 parallel guesses can't all get past a "check then record" gap.
7. **Client:** `useRestorationJob` shows the server's message for a 429, not just for a 400. "Try again" then shows the limit message instead of a generic error.

## Files

- `drizzle/0008_*.sql` and `meta` (generated). `src/lib/db/schema.ts` (modified).
- `src/lib/domain/rate-limits.ts` and its test (new).
- `src/lib/db/rate-limits.ts` and its test (new, PGlite).
- `src/lib/rate-limit/keys.ts` and its test (new, `server-only`). `src/lib/rate-limit/login.ts` and its test (new).
- `src/lib/restoration-jobs/start-restoration.ts`, `restoration-routes.ts` and the route tests (modified).
- `src/components/use-restoration-job.ts` and `restore-panel.test.tsx` (modified).
- CLAUDE.md: a short note under Do's on where the limits live.

## Review focus

1. **Exactly 10 get through.** _Test: "lets exactly 10 of 15 concurrent restorations through"._
2. **The window slides,** so there's no double burst at the hour boundary. _Test: "frees a slot an hour after the oldest hit, not at the top of the hour"._
3. **Nothing personal is stored:** the table holds only hashes, never an IP or email. _Test: "stores only an HMAC of the key"._
4. **Invalid or unowned requests don't use up the quota,** and a limited request creates no row and makes no provider call. _Route tests._
5. **The IP comes from `x-vercel-forwarded-for`,** and a client-sent `x-forwarded-for` is ignored. _Test: "ignores a spoofed x-forwarded-for"._
6. **Login:** the 6th failure inside 15 minutes is refused, and successes don't count. _Tests._

## Risks and open questions

- **Shared IPs:** visitors behind one IP (a campus or office network) share 10 an hour. That's acceptable for the real-user test (PRD §10). Account users (#15) get their own limit.
- **Old rows:** a row per key stays after its hits expire. It's small, holding at most 10 timestamps. The #18 cron can delete rows whose newest hit is old. I'll mention this on #18.
- **Local dev** shares the "unknown" bucket, so heavy local testing can hit 429. Tests use their own DB per file, and e2e (#20) can set distinct headers.

## Out of scope

- The login route itself, and calling the limiter from it (#15).
- Limiting `GET` polls or image routes (not in FR-2 or FR-7).
- Upstash or other external stores.

## Commit sequence

1. `docs(rate-limit): add plan for restoration and login rate limits (#19)`
2. 🔴/🟢 `test(domain)` and `feat(domain)`: rate-limit rules and messages (#19)
3. 🔴/🟢 `test(db)` and `feat(db)`: `rate_limits` table and the atomic sliding window (#19)
4. 🔴/🟢 `test(rate-limit)` and `feat(rate-limit)`: hashed keys and the client IP (#19)
5. 🔴/🟢 `test(rate-limit)` and `feat(rate-limit)`: login attempt limiter (#19)
6. 🔴/🟢 `test(api)` and `feat(api)`: 429 on `POST /api/restorations` (#19)
7. 🔴/🟢 `test(ui)` and `feat(ui)`: show the limit message (#19)
8. 🔵 refactor if worthwhile, plus docs
