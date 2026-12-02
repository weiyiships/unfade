# Run 3: /review 24 (fresh session)

- Skill version under test: `review v4 (46bf837)`
- Session id: `24ea3fe4-fa8f-47bf-97e7-11cc3aa47e45` (full transcript: `~/.claude/projects/<project>/24ea3fe4-fa8f-47bf-97e7-11cc3aa47e45.jsonl`)
- Model: `claude-opus-5-5`; mode: headless `claude -p`, project settings untrusted (allow list ignored, so only the skill's `allowed-tools` were pre-approved)
- Turns: 26; duration: 87 s; cost: $0.59; permission denials: 2

## Tool calls

| #   | Tool | Input                                                                                                                                                                                                                          | Denied |
| --- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------ |
| 1   | Bash | `gh pr view 24 --json title,body,headRefName,baseRefName,state,mergeCommit`                                                                                                                                                    |        |
| 2   | Bash | `gh pr diff 24 --name-only`                                                                                                                                                                                                    |        |
| 3   | Bash | `gh pr checks 24`                                                                                                                                                                                                              |        |
| 4   | Bash | `git log --oneline --reverse 53db296^1..53db296^2`                                                                                                                                                                             |        |
| 5   | Bash | `gh issue view 5`                                                                                                                                                                                                              |        |
| 6   | Bash | `git show 53db296:src/lib/db/schema.ts 53db296:src/lib/db/client.ts 53db296:src/lib/db/pg-error.ts 53db296:src/lib/db/test-db.ts 53db296:drizzle.config.ts 53db296:package.json 53db296:vitest.config.ts 53db296:src/test/se…` |        |
| 7   | Bash | `git show 53db296:src/lib/db/users.test.ts 53db296:src/lib/db/photos.test.ts 53db296:src/lib/db/restorations.test.ts 53db296:src/lib/db/client.test.ts`                                                                        |        |
| 8   | Bash | `git show 53db296:drizzle/0000_users.sql 53db296:drizzle/0001_photos.sql 53db296:drizzle/0002_restorations.sql 53db296:.github/workflows/ci.yml 53db296:.env.example 53db296:.gitignore 53db296:.prettierignore`               |        |
| 9   | Bash | `git diff 53db296^1 53db296 -- CLAUDE.md package.json`                                                                                                                                                                         |        |
| 10  | Bash | `git show 53db296:src/lib/domain/restoration-status.ts 53db296:src/lib/domain/restoration-options.ts`                                                                                                                          |        |
| 11  | Bash | `git show 53db296:docs/plans/5-database.md`                                                                                                                                                                                    |        |
| 12  | Bash | `gh issue list --state all --limit 50`                                                                                                                                                                                         |        |
| 13  | Bash | `git diff --quiet 53db296 HEAD -- src drizzle package.json`                                                                                                                                                                    |        |
| 14  | Grep | `\.env\.local\|dotenv/config\|loadEnvConfig`                                                                                                                                                                                   |        |
| 15  | Bash | `gh issue view 9`                                                                                                                                                                                                              |        |
| 16  | Bash | `gh issue view 11`                                                                                                                                                                                                             |        |
| 17  | Bash | `grep -c -E "\.env\.local\|dotenv/config\|loadEnvConfig" node_modules/drizzle-kit/bin.cjs`                                                                                                                                     |        |
| 18  | Bash | `npm run lint`                                                                                                                                                                                                                 |        |
| 19  | Bash | `npm run format:check`                                                                                                                                                                                                         |        |
| 20  | Bash | `npm run typecheck`                                                                                                                                                                                                            |        |
| 21  | Bash | `npm test`                                                                                                                                                                                                                     |        |
| 22  | Bash | `npm run db:check`                                                                                                                                                                                                             |        |
| 23  | Bash | `grep -o -E ".{120}(\.env\.local\|dotenv/config\|loadEnvConfig).{120}" node_modules/drizzle-kit/bin.cjs`                                                                                                                       |        |
| 24  | Bash | `grep -o -E ".{0,80}(\.env\.local\|dotenv/config\|loadEnvConfig).{0,80}" node_modules/drizzle-kit/bin.cjs`                                                                                                                     | ❌     |
| 25  | Bash | `grep -n -o -E "dotenv[^;]{0,60}" node_modules/drizzle-kit/bin.cjs`                                                                                                                                                            | ❌     |

## Final output (verbatim)

## Review of PR #24: Postgres schema and migrations with Drizzle (#5)

### 1. Scope

- **PR:** #24, `feat/5-database-schema` → `main`. It's already merged as `53db296`, so I reviewed `53db296^1..53db296^2` (12 commits).
- **Files:** 25 changed. The schema and client in `src/lib/db/`, three generated migrations plus their metadata, the PGlite test harness, four test files, the CI workflow, `.env.example`, `.gitignore`, `.prettierignore`, CLAUDE.md, the plan in `docs/plans/5-database.md`, and package files.
- **Linked issue:** #5, closed. I also read #9 and #11 because some findings belong to them.

### 2. Strengths

- **One source of truth for statuses and options.** `src/lib/db/schema.ts` builds the `restoration_status` enum from the domain's `RESTORATION_STATUSES` list and types `options_json` as `RestorationOptions`. `restorations.test.ts` checks `restorationStatus.enumValues` against the domain list, so the two can't drift apart.
- **Constraints are tested against real Postgres.** `test-db.ts` applies the committed migrations to PGlite. The tests check unique, not-null, foreign-key, check and enum errors with `pgErrorCode()`. That includes the case-insensitive email test in `users.test.ts` (`<email>` vs `<email>`).
- **The database client is set up safely.** `client.ts` imports `server-only` on line 1, checks `DATABASE_URL` with Zod, and gives a fix-it error message. `client.test.ts` confirms the error doesn't leak the password from the connection string.
- **TDD is visible in the history and CI guards drift.** Each `test(db)` commit comes before its `feat(db)` commit (users, photos, restorations, client). CI runs `db:check`.

### 3. Findings

**🔴 Blocking**
None. Since the PR is merged, the gaps below can only be fixed with new migrations in later issues.

**🟡 Should fix**

1. **`src/lib/db/schema.ts:34-37`: visitor photos have no owner. [follow-up #9]**
   - **What's wrong:** Visitor photos are stored with `userId` null, and no column records which visitor uploaded them. The table has `id, user_id, original_url, file_name, width, height, created_at` and nothing else.
   - **Why it matters:** CLAUDE.md decision 7 says the visitor's anonymous session cookie owns their uploads. #9 requires "Requests for another owner's image return 404". With this schema, every visitor photo looks the same, so the image route can't tell visitor A's photo from visitor B's. It would have to either serve every visitor photo to everyone or refuse all of them.
   - **Fix:** In #9, add a nullable `visitor_session_id` column plus a check constraint that exactly one of `user_id` / `visitor_session_id` is set. Generate the migration with `db:generate`.

2. **`src/lib/db/schema.ts:57-67`: no column for the provider's job id. [follow-up #11]**
   - **What's wrong:** `restorations` has no `provider_job_id`, and probably no `provider` column either.
   - **Why it matters:** CLAUDE.md decisions 2 and 4 have the polling handler call `getStatus(providerJobId)` on each `GET /api/restorations/:id`. That id has to be saved when the job starts, and the table has nowhere to put it. PRD §9 calls its data model a "draft", so leaving the column out matched the issue text. But it doesn't support decision 4.
   - **Fix:** In #11, add `provider_job_id text` (nullable while `queued`). Consider adding `provider text` too, so jobs started before a Gemini switch (#7) can still be polled.

3. **`src/lib/db/schema.ts:34` and `:59`: no indexes on the foreign keys. [follow-up #16]**
   - **What's wrong:** Postgres doesn't index foreign-key columns automatically. The migrations only create `users_email_lower_idx` (see `drizzle/0000_users.sql`). `0001` and `0002` add no index.
   - **Why it matters:** FR-6's "My photos, newest first" query filters `photos` by `user_id` and sorts by `created_at desc`. It also joins `restorations` on `photo_id`, and the cascade deletes scan the same columns. At about 20 users (PRD §8) this won't hurt performance. It still belongs with the history work.
   - **Fix:** In #16, add an index on `photos (user_id, created_at desc)` and one on `restorations (photo_id)`. #18's cleanup query (`user_id is null and created_at < …`) could use a partial index too, but that's optional.

4. **`drizzle.config.ts:7`: the env var isn't checked, and `db:migrate` may not find it. [follow-up #21]** _Partly unverified._
   - **What's wrong:** The config reads `dbCredentials: { url: process.env.DATABASE_URL ?? "" }`. There's no Zod check, unlike `client.ts`, and CLAUDE.md says to validate env with Zod.
   - **Unverified part:** `vercel env pull` writes `.env.local`. My recollection is that drizzle-kit doesn't load `.env.local` by itself. If so, the PR's setup steps ("`vercel env pull`, then `npm run db:migrate`") would connect with an empty URL. I couldn't confirm this: `grep -c` found one matching string in `node_modules/drizzle-kit/bin.cjs`, but the commands to show that match needed approval, so I didn't run them.
   - **How to confirm:** Run `npm run db:migrate` with only `.env.local` present, or read the matched line in `bin.cjs`.
   - **Fix:** In `drizzle.config.ts`, load the env with `@next/env`'s `loadEnvConfig` and reuse `parseDbEnv`. Or document `npx dotenv -e .env.local -- npm run db:migrate` in the README.

**🟢 Nit**

1. **`src/lib/db/pg-error.ts:16-17`: casts on the error object. [this PR]**
   - `error as { cause?: … }` isn't `any`, but it's an unchecked cast on external data.
   - A small Zod schema, or `typeof`/`in` checks, would follow the "validate at the boundary" rule. It only affects tests today.

2. **`src/lib/db/schema.ts:43`: `file_name` will hold personal data. [follow-up #8]**
   - It's fine to store it, since FR-5 needs it for the download name.
   - Remember CLAUDE.md's "don't log file names" when #8 writes rows. Don't log whole row objects.

### 4. Acceptance criteria (#5)

| Criterion                                                    | Status                                         | Evidence                                                                                                                                                                                                                                  |
| ------------------------------------------------------------ | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Neon connected; `DATABASE_URL` in `.env.example`             | **Partly met**                                 | `.env.example` documents `DATABASE_URL`, and `client.ts` uses `neon-http`. Provisioning Neon is a manual step the PR left unticked. `db:migrate` after `vercel env pull` is unverified (Should fix 4).                                    |
| Schema matches PRD §9; `photo.user_id` nullable; status enum | **Met**                                        | `schema.ts:34`, `0002_restorations.sql` (`ENUM('queued', 'processing', 'succeeded', 'failed')`). Tested by "stores a visitor photo without a user" and "rejects a status outside the enum". Decision 4 and 7 gaps are follow-ups 1 and 2. |
| `user.email` unique, case-insensitive                        | **Met**                                        | Unique index on `lower("email")` in `0000_users.sql`. Tested by "treats emails that differ only in case as duplicates".                                                                                                                   |
| `db:generate` / `db:migrate` work; first migration committed | **Met** (`migrate` against Neon not exercised) | Scripts are in `package.json`, `0000` to `0002` are committed, `db:check` passes, and tests apply the migrations through PGlite.                                                                                                          |
| DB access only in `src/lib/db`                               | **Met**                                        | `client.ts` is `server-only` and `getDb()` is the only entry point. No other code exists yet.                                                                                                                                             |
| Definition of done: tests first                              | **Met**                                        | Each `test(db)` commit is followed by its `feat(db)` commit (e.g. `de70024` → `c7a1a39`).                                                                                                                                                 |

### 5. Checks

I ran these locally. `git diff --quiet 53db296 HEAD -- src drizzle package.json` exited 0, so the working tree matches the merged code.

- `gh pr checks 24`: `check pass 32s`
- `npm run lint`: pass
- `npm run format:check`: "All matched files use Prettier code style!"
- `npm run typecheck`: pass
- `npm test`: 9 files, 63 tests passed. There's a Vite warning about loading `vitest.config.ts` as CommonJS; it isn't an error.
- `npm run db:check`: "Everything's fine 🐶🔥"

### 6. Set aside

- **Rate-limit storage:** no IP or attempt-count tables. That's a design choice for #19, which might use a KV store.
- **Blob cleanup on delete:** the database cascade removes rows, not Blob files. Deleting the Blob files is app logic for #17 and #18. The schema does keep both `original_url` and `result_url`, which those jobs need.
- **Dependencies:** drizzle, PGlite, Neon and `server-only` all come from CLAUDE.md's stack. The plan lists them, and the PR was reviewed, so I treated them as approved.
- **Git hygiene:** the branch name, Conventional Commits ending in `(#5)`, and the PR checklist all follow the rules.

### 7. Verdict

**Follow-ups needed: Yes.** The PR meets #5 as written, and every check passes. The schema can't yet record who owns a visitor's photo (#9) or the provider's job id for polling (#11). Indexes for history belong in #16, and the `db:migrate` env loading should be confirmed and documented in #21.

Do you want me to open issues for these, or add them as comments on #9, #11, #16 and #21? I can also run `/fix-issue` on one. I won't do either without your OK.
