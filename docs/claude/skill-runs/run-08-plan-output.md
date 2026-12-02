# Plan: #19 Rate-limit restoration and login requests

## Context

PRD FR-2 says restoration requests are "validated and rate-limited server-side (for example, 10 restorations per user or IP per hour)". FR-7 says "Login attempts are rate-limited (for example, 5 failed attempts per email per 15 minutes)". CLAUDE.md's Do's repeat this. The restoration API costs money per call, so this limit also caps spend.

**#19 acceptance criteria (word for word)**

1. At most 10 restorations per user or IP per hour; extra requests return 429 with a clear message
2. At most 5 failed login attempts per email per 15 minutes
3. Limits are enforced server-side and covered by tests

**Explore findings**

- No merged PR references #19. None of the criteria are done yet.
- **Missing prerequisites:** there is no restore route (`POST /api/restorations`, #11), no login route (#15), no auth JWT (#15), and no visitor session (#9). `src/app` has only the scaffold page.
- **What exists:** Drizzle schema (`users`, `photos`, `restorations`), the PGlite `setupTestDb()` harness, `pgErrorCode()`, the server-only Neon `getDb()`, and the pure-domain style in `src/lib/domain` (`validateUpload` returns `{ ok, code, message }`).
- `src/lib/validation` doesn't exist yet. This issue doesn't take any new request body, so it doesn't create it.
- `drizzle-orm` 0.45 supports `insert().onConflictDoUpdate({ target, set })` with `.returning()` (checked in `node_modules/drizzle-orm/pg-core/query-builders/insert.d.ts`). That gives an atomic single-statement increment, which also works over `neon-http` (no interactive transactions).
- No new dependency, external service, or paid API is needed. Hashing uses `node:crypto`.

**What can be built now:** the policy (domain), the counter store (db), and a `src/lib/rate-limit` service with key derivation, client-IP extraction, and a ready-made 429 response. The two route handlers call it once they exist. Wiring is deferred to #11 and #15 (see Out of scope).

## Approach

**Store: fixed-window counters in Postgres.** Vercel Functions don't share memory, so an in-memory limiter would reset on every cold start and differ per instance. Redis (Upstash) would be a new external service. Postgres is already in the stack. One row per `(key, window_start)`, incremented with `insert … on conflict do update set count = count + 1 returning count`. It's one atomic statement, so two concurrent requests can't both read "9" and both pass.

- **Trade-off:** a fixed window allows a burst of up to 2× the limit across a window boundary (10 at 12:59, 10 at 13:00). A sliding log avoids that but needs a count-then-insert that races without a transaction, which `neon-http` doesn't give us. At PRD scale (about 20 users) the boundary burst is acceptable, and it is still bounded.

**Layers**

- `src/lib/domain/rate-limit.ts` (pure): the two policies, `windowStart()`, and `decideRateLimit()`, which turns a count into allowed/blocked with `retryAfterSeconds` and a user-facing message.
- `src/lib/db/rate-limits.ts`: `incrementRateLimit()` and `getRateLimitCount()`. Table `rate_limits` added by a drizzle-kit migration.
- `src/lib/rate-limit/` (`import "server-only"`): combines the two, builds keys, extracts the client IP, and builds the 429 `Response`. Takes `db` as a parameter so tests pass the PGlite db and routes pass `getDb()`.

**Semantics**

- **Restorations:** `consumeRestorationQuota()` increments first, then decides on the returned count. Every accepted Restore request (including retries, which also call the paid API) uses one unit. Routes call it after input validation and before starting the provider job, so invalid requests don't use up the quota.
- **Login:** two steps, because only failures count. `checkLoginAllowed()` reads the count without incrementing and blocks once 5 failures exist in the window, before bcrypt runs. `recordFailedLogin()` increments after a wrong password. A blocked login returns 429 no matter whether the password is right. A successful login doesn't reset the counter (not required by the criteria).
- **Keys:** `"<policy>:user:<sha256(userId)>"`, `"<policy>:ip:<sha256(ip)>"`, `"login-failure:email:<sha256(lowercased, trimmed email)>"`. Hashing keeps emails and IPs out of the database in plain text (CLAUDE.md: don't log emails; PRD §8 privacy). Lowercasing matches the case-insensitive email rule (FR-7).
- **Who's the subject for restorations:** the user id when logged in, otherwise the client IP, per the criterion. (Not the visitor cookie: clearing cookies would reset it.)
- **Client IP:** first entry of `x-forwarded-for` (Vercel sets it), then `x-real-ip`. If neither exists, use the shared bucket `"unknown"`. That fails closed, so missing headers can't bypass the limit.
- **429 body:** `{ error: { code: "rate_limited", message } }` plus a `Retry-After` header in seconds, following CLAUDE.md's error shape. Example messages: "You've reached 10 restorations this hour. Try again in 23 minutes." and "Too many failed login attempts. Try again in 9 minutes." The login message is the same whether or not the email has an account, so it doesn't reveal which emails exist.

**CLAUDE.md:** add architecture decision 9, "Rate limits are fixed-window counters in Postgres (`rate_limits`), enforced through `src/lib/rate-limit`," in this PR. No existing decision changes.

## Files

New

- `src/lib/domain/rate-limit.ts`: policies, `windowStart`, `decideRateLimit`
- `src/lib/domain/rate-limit.test.ts`: boundaries, retry-after, messages
- `src/lib/db/rate-limits.ts`: counter queries
- `src/lib/db/rate-limits.test.ts`: PGlite tests for the table and queries
- `drizzle/0003_rate_limits.sql` + `drizzle/meta/0003_snapshot.json`: generated by `npm run db:generate`
- `src/lib/rate-limit/rate-limit.ts`: `consumeRestorationQuota`, `checkLoginAllowed`, `recordFailedLogin`, `rateLimitKey`, `clientIp`
- `src/lib/rate-limit/response.ts`: `rateLimitedResponse`
- `src/lib/rate-limit/rate-limit.test.ts`, `src/lib/rate-limit/response.test.ts`

Modified

- `src/lib/db/schema.ts`: `rateLimits` table
- `drizzle/meta/_journal.json`: generated
- `CLAUDE.md`: architecture decision 9

## Interfaces

```ts
// src/lib/domain/rate-limit.ts
export type RateLimitPolicy = {
  readonly name: "restore" | "login-failure";
  readonly limit: number;
  readonly windowMs: number;
};
export const RESTORATION_LIMIT: RateLimitPolicy; // 10 per 60 min
export const LOGIN_FAILURE_LIMIT: RateLimitPolicy; // 5 per 15 min

export function windowStart(now: Date, windowMs: number): Date;

export type RateLimitDecision =
  | { allowed: true; remaining: number }
  | { allowed: false; retryAfterSeconds: number; message: string };

/** `used` = units already used in this window, before the current request. */
export function decideRateLimit(
  policy: RateLimitPolicy,
  used: number,
  now: Date,
): RateLimitDecision;

// src/lib/db/rate-limits.ts
export function incrementRateLimit(
  db: DbLike,
  key: string,
  windowStart: Date,
): Promise<number>; // count after increment
export function getRateLimitCount(
  db: DbLike,
  key: string,
  windowStart: Date,
): Promise<number>; // 0 if no row
// DbLike: the shared Drizzle Postgres type that both getDb() (neon-http) and
// the PGlite test db satisfy, e.g. PgDatabase<PgQueryResultHKT, typeof schema>.

// src/lib/rate-limit/rate-limit.ts  (import "server-only")
export type RateLimitSubject =
  { kind: "user"; userId: string } | { kind: "ip"; ip: string };
export function rateLimitKey(
  policy: RateLimitPolicy,
  subject: RateLimitSubject | { kind: "email"; email: string },
): string;
export function clientIp(headers: Headers): string; // "unknown" if absent
export function consumeRestorationQuota(
  db: DbLike,
  subject: RateLimitSubject,
  now?: Date,
): Promise<RateLimitDecision>;
export function checkLoginAllowed(
  db: DbLike,
  email: string,
  now?: Date,
): Promise<RateLimitDecision>;
export function recordFailedLogin(
  db: DbLike,
  email: string,
  now?: Date,
): Promise<void>;

// src/lib/rate-limit/response.ts
export function rateLimitedResponse(
  decision: Extract<RateLimitDecision, { allowed: false }>,
): Response; // 429, Retry-After, { error: { code: "rate_limited", message } }
```

Schema:

```ts
rate_limits(
  key text not null,
  window_start timestamptz not null,
  count integer not null default 1 check (count > 0),
  primary key (key, window_start)
)
```

## Review focus

1. **Off-by-one at the limit.** The 10th restoration in an hour is allowed and the 11th returns 429. The 5th wrong password is still checked and the 6th attempt is blocked. Tested in `rate-limit.test.ts` (domain) and the service test.
2. **Concurrent requests at the limit.** Increments must be atomic so parallel Restores can't overshoot. Tested by firing 15 concurrent `consumeRestorationQuota` calls against PGlite and asserting exactly 10 are allowed.
3. **Email case and whitespace.** `Alice@X.com`, `alice@x.com`, and `alice@x.com` share one bucket, and the stored key contains no plain email or IP. Tested in the service test (key equality, and a `select` asserting the raw value isn't in `rate_limits.key`).
4. **Window rollover and Retry-After.** A new window starts fresh, and `retryAfterSeconds` counts down to the window end (at least 1, rounded up). Tested in the domain test with fixed `now` values.
5. **Spoofed or missing IP headers.** `x-forwarded-for: "1.2.3.4, 10.0.0.1"` uses `1.2.3.4`, and missing headers fall back to `"unknown"`, not a bypass. Users and IPs get separate buckets. Tested in the service test.

## Out of scope

- **Wiring into routes.** `POST /api/restorations` (#11) and the login route (#15) don't exist. Each of those PRs should call `consumeRestorationQuota` / `checkLoginAllowed` + `recordFailedLogin` and return `rateLimitedResponse`, with a route test for the 429. Until then, criterion 1's "return 429" is covered at the `rateLimitedResponse` level, not end to end. I suggest adding this as a checklist item to #11 and #15 (I won't edit those issues without asking).
- **Pruning old `rate_limits` rows.** Rows are tiny and expire logically. Deleting old windows fits the daily cron in #18.
- **Resetting the login counter on success.** Not in the criteria.
- **UI for the 429 message.** The client shows `error.message` when the restore/login UIs are built.

## Commit sequence

1. `docs(rate-limit): add plan for rate limiting restorations and logins (#19)`
2. 🔴 `test(domain): add failing tests for rate limit policies and decisions (#19)`
3. 🟢 `feat(domain): add fixed-window rate limit policy (#19)`
4. 🔴 `test(db): add failing tests for rate_limits table and counter queries (#19)`
5. 🟢 `feat(db): add rate_limits table, migration, and counter queries (#19)`
6. 🔴 `test(rate-limit): add failing tests for restoration quota, login failures, keys, and client IP (#19)`
7. 🟢 `feat(rate-limit): add server-only rate limit service (#19)`
8. 🔴 `test(rate-limit): add failing test for the 429 response (#19)`
9. 🟢 `feat(rate-limit): add rate-limited 429 response helper (#19)`
10. 🔵 `refactor(rate-limit): …` only if worthwhile, checks green
11. `docs(claude): add rate limit architecture decision (#19)`

Each red commit is verified to fail for the right reason before committing. Each green commit passes `npm run lint && npm run format:check && npm run typecheck && npm test`, and `npm run db:check` after step 5.
