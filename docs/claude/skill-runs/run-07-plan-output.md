# Plan: #19 Rate-limit restoration and login requests

## Context

PRD FR-2: "Restoration requests are validated and rate-limited server-side (for example, 10 restorations per user or IP per hour)." PRD FR-7: "Login attempts are rate-limited (for example, 5 failed attempts per email per 15 minutes)." CLAUDE.md Do's: "rate-limit restoration and login endpoints server-side".

**#19 acceptance criteria (word for word)**

1. At most 10 restorations per user or IP per hour; extra requests return 429 with a clear message
2. At most 5 failed login attempts per email per 15 minutes
3. Limits are enforced server-side and covered by tests

**Explore findings**

- No merged PR mentions #19. All three criteria are **not started**.
- **Prerequisites:**
  - Postgres + Drizzle + PGlite test harness (#5): ✅ merged (`src/lib/db`, `setupTestDb()`).
  - `POST /api/restorations` route (#11): ❌ not built. No `src/app/api` exists.
  - Login route / auth (#15): ❌ not built.
  - Visitor session cookie (#9): ❌ not built. Not needed: the issue keys visitors by IP.
- So the limiter itself (domain rules, atomic DB store, 429 response helper, client-IP helper) can be built and fully tested now. **Calling it from the two routes has to wait for #11 and #15.** Those PRs then only need about 3 lines each (see Interfaces).
- `drizzle-orm/neon-http` throws `"No transactions support in neon-http driver"` (`node_modules/drizzle-orm/neon-http/session.js:152`). So a check-then-insert in a transaction is impossible in production. The check and the record must happen in **one SQL statement**.
- In-memory counters don't work on Vercel because each function instance has its own memory. Upstash/Redis would be a new external service. Postgres is already here and is enough for about 20 concurrent users (PRD §8). **No new dependency or service is needed.**

## Approach

**Sliding-window log, one row per (bucket, key), updated by a single atomic upsert.**

- Table `rate_limits(bucket text, key_hash text, hits timestamptz[], allowed boolean, primary key (bucket, key_hash))`.
- `consume` runs `INSERT … ON CONFLICT (bucket, key_hash) DO UPDATE SET hits = …, allowed = … RETURNING hits, allowed`.
  - In the `DO UPDATE`, Postgres locks the conflicting row and evaluates against its latest committed version. Concurrent requests for the same key are therefore serialized, so 11 parallel restores can't all pass. This works on neon-http because it's one statement.
  - The update drops hits older than `now - window`. If fewer than `limit` remain, it appends `now` and sets `allowed = true`. Otherwise it keeps the hits and sets `allowed = false`. So the array never holds more than `limit` entries.
  - This is a true rolling window. A fixed-window counter would allow 20 restores in a few minutes around the hour boundary, which breaks "at most 10 per hour".
- `now` is passed in from the caller rather than read from SQL `now()`, so tests control the clock.

**Where each piece lives**

- `src/lib/domain/rate-limit.ts` (pure): the rules `RATE_LIMITS` (restoration 10/1h, loginAttempt 5/15min), `restorationLimitKey({ userId, ip })` (user id wins over IP), `loginLimitKey(email)` (trim + lowercase, matching the case-insensitive email index), `retryAfterSeconds(hits, now, rule)`, and `rateLimitMessage(bucket, retryAfterSeconds)` (human-friendly minutes).
- `src/lib/db/rate-limits.ts` (server-only DB access): `consumeRateLimit` and `refundRateLimit`. Keys are SHA-256 hashed with `node:crypto` before storage, so **no raw emails or IPs are written to the database** (CLAUDE.md: emails are personal data).
- `src/lib/rate-limit/index.ts` (server-only service): `checkRestorationLimit`, `reserveLoginAttempt`, and `releaseLoginAttempt`. These compose the domain rules with the store, and routes call these.
- `src/lib/http/` has `clientIp(headers)` and `rateLimitedResponse(result)`. The second returns 429 with `{ error: { code: "rate_limited", message } }` and a `Retry-After` header, built on the standard `Response.json` (no Next import).

**Login semantics: reserve, then refund on success.** The login route calls `reserveLoginAttempt(email)` _before_ checking the password. If that is denied, it returns 429. If the password is correct, `releaseLoginAttempt` removes that hit. So only failures stay counted, and parallel guesses can't slip past the limit, as they could with a peek-then-record approach. The limiter applies whether or not the email has an account, so a 429 never reveals which emails are registered.

**Database errors fail closed.** If the store throws, the error propagates and the route returns 500. Failing open would turn a DB outage into unlimited paid provider calls or unlimited password guesses.

**Trade-off:** the domain rule (count hits in the window and compare to the limit) is also expressed in the SQL `CASE`. That's unavoidable without transactions. The domain owns the numbers and the retry-after math, the SQL only does the atomic count, and a test checks that the two agree at the boundary (the 10th hit is allowed, the 11th is denied).

**CLAUDE.md:** no architecture decision changes. Rate limiting is already listed under Do's, so no CLAUDE.md edit is needed.

## Files

New:

- `src/lib/domain/rate-limit.ts` + `.test.ts`: rules, key builders, retry-after math, messages
- `src/lib/db/rate-limits.ts` + `.test.ts`: atomic `consumeRateLimit` and `refundRateLimit` against PGlite
- `src/lib/rate-limit/index.ts` + `.test.ts`: `checkRestorationLimit`, `reserveLoginAttempt`, `releaseLoginAttempt`
- `src/lib/http/client-ip.ts` + `.test.ts`: client IP from request headers
- `src/lib/http/rate-limited-response.ts` + `.test.ts`: the 429 response
- `drizzle/0003_rate_limits.sql` + meta: generated by `npm run db:generate`

Modified:

- `src/lib/db/schema.ts`: `rateLimits` table

## Interfaces

```ts
// src/lib/domain/rate-limit.ts
export type RateLimitBucket = "restoration" | "loginAttempt";
export type RateLimitRule = { limit: number; windowMs: number };
export const RATE_LIMITS: Record<RateLimitBucket, RateLimitRule>;
//   restoration: { limit: 10, windowMs: 60 * 60_000 }, loginAttempt: { limit: 5, windowMs: 15 * 60_000 }
export function restorationLimitKey(who: {
  userId: string | null;
  ip: string | null;
}): string;
//   "user:<id>" | "ip:<ip>" | "ip:unknown"
export function loginLimitKey(email: string): string; // "email:<trimmed lowercase>"
export function retryAfterSeconds(
  hits: readonly Date[],
  now: Date,
  rule: RateLimitRule,
): number; // ceil, ≥ 1
export function rateLimitMessage(
  bucket: RateLimitBucket,
  retryAfterSeconds: number,
): string;
export type RateLimitResult =
  | { allowed: true; remaining: number }
  | { allowed: false; retryAfterSeconds: number; message: string };

// src/lib/db/rate-limits.ts  (import "server-only")
type AnyPgDb = PgDatabase<PgQueryResultHKT, typeof schema>; // accepts both getDb() and the PGlite test db
export async function consumeRateLimit(
  db: AnyPgDb,
  bucket: RateLimitBucket,
  key: string,
  now: Date,
): Promise<{ allowed: boolean; hits: Date[] }>;
export async function refundRateLimit(
  db: AnyPgDb,
  bucket: RateLimitBucket,
  key: string,
  hitAt: Date,
): Promise<void>;

// src/lib/rate-limit/index.ts  (import "server-only")
type Deps = { db?: AnyPgDb; now?: () => Date }; // defaults: getDb(), () => new Date()
export function checkRestorationLimit(
  who: { userId: string | null; ip: string | null },
  deps?: Deps,
): Promise<RateLimitResult>;
export function reserveLoginAttempt(
  email: string,
  deps?: Deps,
): Promise<RateLimitResult & { reservation?: Date }>;
export function releaseLoginAttempt(
  email: string,
  reservation: Date,
  deps?: Deps,
): Promise<void>;

// src/lib/http/client-ip.ts
export function clientIp(headers: Headers): string | null; // x-real-ip, else first x-forwarded-for entry, validated with z.ipv4()/z.ipv6()

// src/lib/http/rate-limited-response.ts
export function rateLimitedResponse(result: {
  retryAfterSeconds: number;
  message: string;
}): Response;
//   429, body { error: { code: "rate_limited", message } }, header Retry-After
```

Intended route usage (for #11 and #15, not built here):

```ts
const limit = await checkRestorationLimit({
  userId,
  ip: clientIp(req.headers),
});
if (!limit.allowed) return rateLimitedResponse(limit);
```

## Review focus

1. **Concurrency:** 15 parallel `consumeRateLimit` calls for one key allow exactly 10 (restoration). Parallel login reservations allow exactly 5. This is the main reason for the single-statement upsert.
2. **Window boundary and expiry:** the 10th hit in an hour is allowed and the 11th is denied. A hit exactly `windowMs` old no longer counts. `Retry-After` equals the time until the oldest hit expires (ceil, at least 1 s). The domain test and the DB test agree on the limit.
3. **Key isolation and normalization:** user A's limit doesn't affect user B or an IP. A logged-in user is keyed by user id, not IP, so a shared NAT doesn't block account users. `Alice@X.com ` and `alice@x.com` share one login bucket. The restoration and login buckets are independent.
4. **Login semantics:** a successful login refunds its reservation, so only failures count. A 6th attempt is denied _even with the right password_. Limits apply to emails with no account, so a 429 doesn't reveal which emails exist.
5. **Privacy and spoofing:** the stored `key_hash` contains no raw email or IP. A malformed or missing IP header falls back to `ip:unknown`, a shared bucket, rather than letting garbage header values create unlimited fresh buckets.

## Out of scope

- **Calling the limiter from `POST /api/restorations` and the login route**, plus the end-to-end "extra request returns 429" check. Those routes are #11 and #15. This PR builds and tests everything up to the `Response`. Those PRs add the call and a route test. Criterion 1's "return 429" is therefore **partly** met here, and I'll list it in the PR.
- **Retries:** a retry (`failed → queued`) should also count, because it makes another paid provider call. That decision belongs in #11's route. I'll note it there.
- **Pruning stale `rate_limits` rows** (one small row per key). The daily cron in #18 can delete rows whose newest hit is older than 1 h.
- **Which header to trust for the client IP:** to my understanding Vercel sets `x-real-ip` and overwrites `x-forwarded-for`, but I haven't checked this against Vercel's docs in this session. Verify it when wiring #11.

## Commit sequence

1. `docs(rate-limit): add plan for restoration and login rate limits (#19)`
2. 🔴 `test(rate-limit): add failing tests for rate limit rules, keys, and retry-after (#19)`
3. 🟢 `feat(rate-limit): add pure rate limit rules and key builders (#19)`
4. 🔴 `test(db): add failing tests for atomic sliding-window rate limit store (#19)`: allows up to the limit, denies the next one, expiry, concurrency, refund, hashed keys
5. 🟢 `feat(db): add rate_limits table, migration, and consume/refund store (#19)`
6. 🔴 `test(rate-limit): add failing tests for restoration and login limit service (#19)`
7. 🟢 `feat(rate-limit): add restoration and login limit service (#19)`
8. 🔴 `test(http): add failing tests for client IP and 429 response helpers (#19)`
9. 🟢 `feat(http): add client IP and rate-limited response helpers (#19)`
10. 🔵 `refactor(rate-limit): …` only if something is worth it

Each 🔴 commit is shown to fail for the right reason, such as a missing export or a wrong count, not a syntax error. Each 🟢 commit passes `npm run lint && npm run format:check && npm run typecheck && npm test`, plus `npm run db:check` after step 5.
