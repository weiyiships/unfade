# Run 8: /add-feature 19 (fresh session, re-test)

- Skill version under test: `add-feature v3 (c93ba38)`
- Session id: `5d3a5a1e-a35a-40b8-b476-93c4984b33df` (full transcript: `~/.claude/projects/<project>/5d3a5a1e-a35a-40b8-b476-93c4984b33df.jsonl`)
- Model: `claude-opus-5-5`; mode: headless `claude -p`, project settings untrusted (allow list ignored, so only the skill's `allowed-tools` were pre-approved)
- Turns: 25; duration: 121 s; cost: $0.66; permission denials: 2

## Tool calls

| #   | Tool  | Input                                                                                       | Denied     |
| --- | ----- | ------------------------------------------------------------------------------------------- | ---------- |
| 1   | Bash  | `gh issue view 19 --comments`                                                               |            |
| 2   | Bash  | `gh pr list --state merged --search "#19"`                                                  |            |
| 3   | Bash  | `git ls-tree -r --name-only HEAD`                                                           | ❌         |
| 4   | Bash  | `gh issue view 19 --json number,title,body,state,comments,labels`                           |            |
| 5   | Bash  | `git ls-files`                                                                              |            |
| 6   | Bash  | `git fetch origin`                                                                          | ❌         |
| 7   | Bash  | `gh pr list --state all --limit 30`                                                         |            |
| 8   | Bash  | `gh issue list --state all --limit 40`                                                      |            |
| 9   | Read  | `/Users/xzhuge/Downloads/NEU/CS-6983/project_3/unfade/docs/plans/5-database.md`             |            |
| 10  | Read  | `/Users/xzhuge/Downloads/NEU/CS-6983/project_3/unfade/src/lib/db/schema.ts`                 |            |
| 11  | Read  | `/Users/xzhuge/Downloads/NEU/CS-6983/project_3/unfade/src/lib/db/test-db.ts`                |            |
| 12  | Read  | `/Users/xzhuge/Downloads/NEU/CS-6983/project_3/unfade/package.json`                         |            |
| 13  | Read  | `/Users/xzhuge/Downloads/NEU/CS-6983/project_3/unfade/src/lib/domain/restoration-status.ts` |            |
| 14  | Read  | `/Users/xzhuge/Downloads/NEU/CS-6983/project_3/unfade/src/lib/db/restorations.test.ts`      |            |
| 15  | Read  | `/Users/xzhuge/Downloads/NEU/CS-6983/project_3/unfade/src/lib/db/pg-error.ts`               |            |
| 16  | Read  | `/Users/xzhuge/Downloads/NEU/CS-6983/project_3/unfade/src/lib/db/client.ts`                 |            |
| 17  | Read  | `/Users/xzhuge/Downloads/NEU/CS-6983/project_3/unfade/src/lib/domain/upload-validation.ts`  |            |
| 18  | Read  | `/Users/xzhuge/Downloads/NEU/CS-6983/project_3/unfade/vitest.config.ts`                     |            |
| 19  | Bash  | `grep -n "onConflictDoUpdate\\                                                              | setWhere\\ | targetWhere" node_modules/drizzle-orm/pg-core/query-builders/insert.d.ts` |     |
| 20  | Bash  | `git switch main`                                                                           |            |
| 21  | Bash  | `git pull`                                                                                  |            |
| 22  | Bash  | `git checkout -b feat/19-rate-limit`                                                        |            |
| 23  | Bash  | `git ls-files src docs/plans`                                                               |            |
| 24  | Write | `/Users/xzhuge/Downloads/NEU/CS-6983/project_3/unfade/docs/plans/19-rate-limit.md`          |            |

## Final output (verbatim)

I've written the plan to `docs/plans/19-rate-limit.md` on the new branch `feat/19-rate-limit` (made from an up-to-date `main`). It isn't committed yet.

**Acceptance criteria**

| #   | Criterion                                                                                       | Status      |
| --- | ----------------------------------------------------------------------------------------------- | ----------- |
| 1   | At most 10 restorations per user or IP per hour; extra requests return 429 with a clear message | Not started |
| 2   | At most 5 failed login attempts per email per 15 minutes                                        | Not started |
| 3   | Limits are enforced server-side and covered by tests                                            | Not started |

**Prerequisites**

- **Missing:** the restore route (#11), the login route and auth JWT (#15), and the visitor session (#9). Nothing exists in `src/app` beyond the starter page.
- **Already there:** the Drizzle schema, the in-memory test database (`setupTestDb()`), `getDb()`, and the pure-domain style. Drizzle 0.45 can do an atomic upsert with `returning` (I checked the installed type definitions).
- **What I'd build now:** the rate-limit policy (domain), a counter table and its queries (db), and a server-only `src/lib/rate-limit` service that also builds the 429 response. Hooking it into the two routes waits for #11 and #15.

**Design**

- **Storage:** fixed one-hour or 15-minute windows, counted in a new Postgres table `rate_limits(key, window_start, count)`. Each request bumps the count with one atomic statement.
  - It needs no new dependency or service. I ruled out an in-memory limiter (it resets per serverless instance) and Redis/Upstash (a new service).
  - Trade-off: someone can get up to 2× the limit by sending requests on both sides of a window boundary.
- **Restorations:** every accepted Restore uses one unit, retries included. Logged-in users are counted by user id, visitors by IP.
- **Login:** before checking the password, the route asks whether the email is under the limit. Only wrong passwords add to the count. A blocked login returns 429 with the same message whether or not the email has an account.
- **Privacy:** emails and IPs are stored only as SHA-256 hashes. Emails are lowercased and trimmed first.
- **CLAUDE.md:** this adds a new architecture decision 9 for rate limiting, in this PR. No existing decision changes.

**Review focus (each one gets a test)**

1. Off-by-one: the 10th restoration passes and the 11th is blocked; the 6th login attempt after 5 failures is blocked.
2. 15 concurrent restore requests: exactly 10 get through.
3. Different email casing and spacing share one count, and no plain email or IP is stored.
4. A new window starts fresh, and `Retry-After` counts down correctly.
5. `x-forwarded-for` parsing: if the header is missing, requests go into a shared `"unknown"` bucket instead of skipping the limit; users and IPs are counted separately.

**Out of scope:** hooking the limits into the routes (#11, #15), deleting old counter rows (fits the cron job in #18), resetting the login count on success, and the UI for the error message.

**Commits:** plan → 🔴/🟢 domain → 🔴/🟢 db table and migration → 🔴/🟢 service → 🔴/🟢 429 response → 🔵 refactor if worthwhile → docs(claude). Each commit ends in `(#19)`.

One thing to decide: until #11 and #15 land, criterion 1's "return 429" is tested only on the response the routes will send, not through a real route. I'd suggest adding "call the rate limiter" to the #11 and #15 checklists. Should I comment on those issues, or will you?

Approve this plan?
