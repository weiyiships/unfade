# Run 7: /add-feature 19 (fresh session)

- Skill version under test: `add-feature v2 (5a5804c)`
- Session id: `7027457f-c29b-4652-a2d5-c76d75a7f24f` (full transcript: `~/.claude/projects/<project>/7027457f-c29b-4652-a2d5-c76d75a7f24f.jsonl`)
- Model: `claude-opus-5-5`; mode: headless `claude -p`, project settings untrusted (allow list ignored, so only the skill's `allowed-tools` were pre-approved)
- Turns: 9; duration: 111 s; cost: $0.59; permission denials: 1

## Tool calls

| #   | Tool  | Input                                                                                                                                                                                                  | Denied                                                                                                   |
| --- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| 1   | Bash  | `gh issue view 19 --comments`                                                                                                                                                                          |                                                                                                          |
| 2   | Bash  | `gh pr list --state merged --search "#19"; git log --oneline -15 main; ls docs/plans src src/lib src/lib/* 2>&1 \| head -80`                                                                           |                                                                                                          |
| 3   | Bash  | `gh issue view 19 --comments 2>&1; echo "exit=$?"`                                                                                                                                                     | ❌                                                                                                       |
| 4   | Bash  | `gh issue view 19 --json number,title,body,state,labels,comments`                                                                                                                                      |                                                                                                          |
| 5   | Bash  | `cat docs/plans/5-database.md src/lib/db/schema.ts src/lib/db/test-db.ts src/lib/db/pg-error.ts src/lib/db/client.ts package.json; ls drizzle src/app src/test; gh issue list --state open --limit 40` |                                                                                                          |
| 6   | Bash  | `grep -n "transaction" node_modules/drizzle-orm/neon-http/session.js \| head; grep -n "class PgDatabase\\                                                                                              | export declare class PgDatabase" node_modules/drizzle-orm/pg-core/db.d.ts; grep -n "onConflictDoUpdate\\ | setWhere\\ | ta…` |     |
| 7   | Write | `/Users/xzhuge/Downloads/NEU/CS-6983/project_3/unfade/docs/plans/19-rate-limiting.md`                                                                                                                  |                                                                                                          |
| 8   | Edit  | `/Users/xzhuge/Downloads/NEU/CS-6983/project_3/unfade/docs/plans/19-rate-limiting.md`                                                                                                                  |                                                                                                          |

## Final output (verbatim)

The plan for #19 is written to `docs/plans/19-rate-limiting.md`. It isn't committed yet: it's an untracked file in your current branch (`chore/claude-skills`), and it will move to `feat/19-rate-limiting` once you approve it.

**The limiter can be built and tested now, but nothing can call it yet.** The restore route (#11) and the login route (#15) don't exist, so this PR stops at the 429 response, and those two PRs each add a ~3-line call.

**Acceptance criteria**

| #   | Criterion                                                                                       | Status before this PR | After this PR                                                                        |
| --- | ----------------------------------------------------------------------------------------------- | --------------------- | ------------------------------------------------------------------------------------ |
| 1   | At most 10 restorations per user or IP per hour; extra requests return 429 with a clear message | not started           | partly: limiter, message and 429 response built and tested; route call waits for #11 |
| 2   | At most 5 failed login attempts per email per 15 minutes                                        | not started           | partly: limiter built and tested; route call waits for #15                           |
| 3   | Limits are enforced server-side and covered by tests                                            | not started           | done for the limiter itself                                                          |

**Prerequisites**

- #5 database and test harness: merged.
- #11 restore route: not built.
- #15 login route: not built.
- #9 visitor session: not needed, because visitors are limited by IP as the issue says.

**Key design choice:** the limits are stored in a new Postgres `rate_limits` table, one row per user, IP or email. Each check is a single SQL statement that counts and records the request in one step. It has to be one statement because the production database driver doesn't support transactions (it throws "No transactions support in neon-http driver"). Doing it in one step means parallel requests can't slip past the limit. The window is a true rolling hour, not a fixed one: a fixed window would allow 20 restores in a few minutes around the hour boundary. There's no new dependency or service, since in-memory counters don't work on Vercel and Redis would be a new service.

**How login is limited:** an attempt is counted _before_ the password is checked, and removed again if the login succeeds, so only failures stay counted. The limit applies to emails without an account too, so a 429 doesn't reveal which emails are registered. Emails and IPs are stored only as SHA-256 hashes. If the database fails, the limiter blocks the request rather than allowing it.

**Review focus (each gets a test)**

1. **Concurrency:** 15 parallel restore requests let exactly 10 through, and parallel logins let exactly 5 through.
2. **Window edges:** the 10th request is allowed and the 11th denied, a request exactly one window old no longer counts, and the `Retry-After` time is correct.
3. **Separate limits:** each user, IP and limit type is counted separately. A logged-in user is limited by account, not by IP. Email case and spaces are ignored.
4. **Login:** a successful login removes its attempt from the count, a 6th attempt is denied even with the right password, and emails without an account are limited too.
5. **Privacy:** no raw email or IP is stored, and a missing or malformed IP header goes into one shared `ip:unknown` limit.

**Commit sequence**

1. `docs(rate-limit)`: plan
2. 🔴/🟢 Pure rules, keys and retry-after math (`src/lib/domain/rate-limit.ts`)
3. 🔴/🟢 `rate_limits` table, migration, and the count-and-record / refund functions (`src/lib/db/rate-limits.ts`)
4. 🔴/🟢 Restoration and login limit functions for routes to call (`src/lib/rate-limit/`)
5. 🔴/🟢 Client IP and 429 response helpers (`src/lib/http/`)
6. 🔵 Refactor only if worthwhile

**Unverified:** I believe Vercel sets `x-real-ip` and overwrites `x-forwarded-for` so clients can't fake their IP, but I haven't checked Vercel's docs. This should be confirmed when #11 wires up the limiter.

No CLAUDE.md change is needed.

Approve this plan?
