# Run 10: /report-bugs v2 on bug list A (fresh session, then resumed with "all")

- Skill version under test: `report-bugs v2 (6b063f1)`
- Session id: `c6545bc5-facb-46c4-8366-4de7750b0a76` (full transcript: `~/.claude/projects/<project>/c6545bc5-facb-46c4-8366-4de7750b0a76.jsonl`)
- Model: `claude-opus-5-5`; mode: headless `claude -p --output-format stream-json`, default permission mode, then `claude -p --resume <id> "all"`. The `ask` rule blocked the create in the resume, so the approved drafts were posted from the interactive session with the skill's exact bodies: #29 and a comment on #11.
- Turns: 30; duration: 90 s; cost: $0.78 (cumulative across the resume); permission denials: 2
- Same input as run 9, for a direct v1 → v2 comparison.

## Tool calls

| #   | Tool | Input                                                                                     | Denied          |
| --- | ---- | ----------------------------------------------------------------------------------------- | --------------- |
| 1   | Bash | `git rev-parse --abbrev-ref HEAD`                                                         |                 |
| 2   | Bash | `git rev-parse --short HEAD`                                                              |                 |
| 3   | Bash | `git ls-files src drizzle package.json drizzle.config.ts`                                 |                 |
| 4   | Read | `<repo>/src/lib/restoration/fake-provider.ts`                                             |                 |
| 5   | Read | `<repo>/src/lib/restoration/select-provider.ts`                                           |                 |
| 6   | Read | `<repo>/src/lib/db/schema.ts`                                                             |                 |
| 7   | Read | `<repo>/drizzle.config.ts`                                                                |                 |
| 8   | Read | `<repo>/package.json`                                                                     |                 |
| 9   | Read | `<repo>/drizzle/0002_restorations.sql`                                                    |                 |
| 10  | Read | `<repo>/src/lib/restoration/types.ts`                                                     |                 |
| 11  | Bash | `grep -rn -i "dotenv\\                                                                    | \.env\.local\\  | DATABASE_URL" README.md docs .env.example .github drizzle.config.ts src` |               |
| 12  | Bash | `grep -c "dotenv" node_modules/drizzle-kit/bin.cjs`                                       |                 |
| 13  | Bash | `gh issue list --state all --limit 100 --json number,title,state,labels,milestone`        |                 |
| 14  | Bash | `gh pr list --state all --limit 50 --json number,title,state,headRefName`                 |                 |
| 15  | Bash | `gh issue view 11`                                                                        |                 |
| 16  | Bash | `gh issue view 10`                                                                        |                 |
| 17  | Bash | `gh pr view 28 --json title,body,files`                                                   |                 |
| 18  | Bash | `gh issue list --state all --search "FakeProvider unknown job" --json number,title,state` |                 |
| 19  | Bash | `gh issue list --state all --search "provider job id" --json number,title,state`          |                 |
| 20  | Bash | `gh issue list --state all --search "polling getStatus" --json number,title,state`        |                 |
| 21  | Bash | `gh pr list --state open --search "provider" --json number,title,headRefName`             |                 |
| 22  | Bash | `grep -rn -i "provider_job_id\\                                                           | providerJobId\\ | FakeProvider\\                                                           | Unknown job\\ | selectProvider" docs` |     |
| 23  | Bash | `git log --oneline -5 -- src/lib/restoration src/lib/db/schema.ts`                        |                 |
| 24  | Bash | `gh pr view 26 --json state,title,headRefName`                                            |                 |
| 25  | Bash | `git log --oneline -3 -- src/lib/restoration`                                             |                 |
| 26  | Read | `<repo>/src/lib/restoration/fake-provider.test.ts`                                        |                 |

## Output at the approval gate (verbatim)

I checked all three bugs on `chore/report-bugs-skill` at `6b063f1`. Two of them already have a record, so only one new issue is needed, plus one comment on #11.

**Environment:** branch `chore/report-bugs-skill`, commit `6b063f1`

| ID  | Bug (expected vs. actual)                                                                                                                                                                                                                                | Result                                                                  | Proposed title                                                                  | Labels      | Milestone           |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ----------- | ------------------- |
| B1  | Expected: with `RESTORATION_PROVIDER=fake`, a job started in one request can be polled in a later one. Actual: every `selectProvider()` call returns a `new FakeProvider()` with an empty in-memory map, so `getStatus` returns `failed` / "Unknown job" | **New** (related #10, #11, #20)                                         | FakeProvider loses job state between requests, so polling reports "Unknown job" | `bug`, `p0` | Sprint 1            |
| B2  | Expected: the provider job id is saved when the job starts, so `GET /api/restorations/:id` can call `getStatus` (decision 4). Actual: `restorations` has no `provider_job_id` column                                                                     | **Add to #11** (the #11 review follow-up was never filed)               | — (comment)                                                                     | —           | Sprint 1 (from #11) |
| B3  | Expected: `npm run db:migrate` reads `DATABASE_URL` from `.env.local`. Actual: it doesn't                                                                                                                                                                | **Duplicate of #25**. Open PR #26 (`fix/25-drizzle-env-local`) fixes it | —                                                                               | —           | —                   |

**About B1:** the polling route doesn't exist yet at this commit. I haven't seen the "Unknown job" result over HTTP myself. I confirmed it by reading the code, and the steps below show it without the route.

**About B3:** #25 is still open, and the fix is in PR #26, which hasn't merged. This branch still has the old `drizzle.config.ts:7`. The review in `docs/claude/skill-runs/run-05-review-v5.md` found that a stray `.env` takes priority over `.env.local` in that PR. That needs resolving before it merges.

---

### B1: new issue

**Title:** FakeProvider loses job state between requests, so polling reports "Unknown job"
**Labels:** `bug`, `p0` · **Milestone:** Sprint 1

```markdown
**User story:** US-2 (see `docs/PRD.md` §6). Related: #10, #11, #20.

**Context:** Found while checking the fake provider for the polling flow, on `chore/report-bugs-skill` at `6b063f1`. Breaks `CLAUDE.md` decision 4 (start the job in one request, poll it with `GET /api/restorations/:id` in later ones) and the testing strategy (Playwright e2e runs with `RESTORATION_PROVIDER=fake`).

## Bug

`FakeProvider` keeps job state in an in-memory map on the instance, and `selectProvider()` creates a new instance on every call. So a job started in one request is unknown to the provider that handles the next poll.

- **Expected:** With `RESTORATION_PROVIDER=fake`, `getStatus(providerJobId)` on any provider instance (another request, another function instance, or after a dev-server reload) returns `processing` and then `succeeded`, or `failed` when set up to fail. The answer depends only on the job id and its options.
- **Actual:** `src/lib/restoration/select-provider.ts:14` returns `new FakeProvider()` on each call. The state lives in `private readonly polls = new Map()` (`src/lib/restoration/fake-provider.ts:8`), filled only by `start()` (`:19`). A new instance hits `src/lib/restoration/fake-provider.ts:25` and returns `{ status: "failed", error: "Unknown job" }`. A module-level singleton would not fix this either: Vercel functions and dev-server reloads don't share memory.

## Steps to reproduce

Found by reading the code. There is no polling route yet at this commit. To see it without the route:

1. `const a = selectProvider({ RESTORATION_PROVIDER: "fake" })`
2. `const id = await a.start({ restorationId: "r1", imageUrl: "blob://original", steps: [{ kind: "restore" }] })` (returns `"fake-r1"`)
3. `const b = selectProvider({ RESTORATION_PROVIDER: "fake" })`, which stands in for the poll request
4. `await b.getStatus(id)` returns `{ status: "failed", error: "Unknown job" }` (`fake-provider.ts:25`), not `processing`

The current test `reports failed for an unknown job id` (`src/lib/restoration/fake-provider.test.ts:37`) and the other tests only use a single instance, so they don't catch this.

## Impact

Blocks the polling flow in #11 with the fake provider, and every Playwright flow in #20 that waits for a restoration to finish (upload → restore → compare → download, error and retry). **Priority p0:** it blocks the P0 issue #11 and P0 story US-2's end-to-end tests.

## Acceptance criteria

- [ ] A job started on one `FakeProvider` instance can be polled to `succeeded` on a different instance (for example, by deriving status from the job id or the time it started, not from instance memory)
- [ ] The failure mode (`fail: true`) also works across instances, so e2e can test the error and retry path
- [ ] The results are still deterministic, with no real provider calls and no network
- [ ] Covered by a regression test that fails before the fix (start on instance A, poll on instance B)

## Definition of done

- [ ] Tests written first and passing
- [ ] `npm run lint && npm run format:check && npm run typecheck && npm test` passes
- [ ] PR reviewed and approved by the other partner
```

---

### B2: comment on #11

```markdown
**Missing acceptance criterion: save the provider job id**

On `chore/report-bugs-skill` at `6b063f1`, the `restorations` table has no column for the id returned by `RestorationProvider.start()`. See `src/lib/db/schema.ts:57-68` and `drizzle/0002_restorations.sql:2-11`. The columns are `id, photo_id, options_json, status, result_url, error, created_at, completed_at`. Without that id, `GET /api/restorations/:id` can't call `getStatus(providerJobId)` (`src/lib/restoration/types.ts:16`, `CLAUDE.md` decision 4). Found by reading the code. `\d restorations` on a migrated database shows no such column.

The same gap was noted as a follow-up in the review log `docs/claude/skill-runs/run-03-review-v4.md:68-70`, but it never became an issue.

Proposed criteria for this issue:

- [ ] A drizzle-kit migration adds `provider_job_id text` to `restorations` (nullable while `queued`), and it's saved when the provider job starts
- [ ] The polling handler reads `provider_job_id` from the row to call `getStatus`. A row with no id is reported as `failed` through the domain transition function, not by throwing
- [ ] (Consider) a `provider text` column, so jobs started before a provider switch (#7) can still be polled
- [ ] A PGlite test (`setupTestDb()`) covers saving and reading back the provider job id
```

---

Create these? Reply `all`, list the IDs to create, or tell me what to change.

## Tool calls after resume 1

| #   | Tool | Input                                                                                                                                                                                                  | Denied |
| --- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------ |
| 1   | Bash | `gh issue create --title "FakeProvider loses job state between requests, so polling reports \"Unknown job\"" --label bug --label p0 --milestone "Sprint 1" --body-file - <<'EOF' ⏎ <draft body> ⏎ EOF` | ❌     |
| 2   | Bash | `gh issue comment 11 --body-file - <<'EOF' ⏎ <draft body> ⏎ EOF`                                                                                                                                       | ❌     |

## Final output after resume (verbatim)

I didn't create the issue or post the comment. Both commands were blocked by permissions, so nothing changed on GitHub.

| ID  | Bug                                                                             | Result                                | Status                             |
| --- | ------------------------------------------------------------------------------- | ------------------------------------- | ---------------------------------- |
| B1  | FakeProvider loses job state between requests, so polling reports "Unknown job" | New (`bug`, `p0`, Sprint 1)           | **Not created**: permission denied |
| B2  | `restorations` has no `provider_job_id` column                                  | Add to #11                            | **Not posted**: approval required  |
| B3  | `db:migrate` ignores `.env.local`                                               | Duplicate of #25 (fix in open PR #26) | Nothing to create                  |

**Commands still to run.** The bodies are the drafts from my previous message, unchanged:

1. **B1:**
   ```bash
   gh issue create --title "FakeProvider loses job state between requests, so polling reports \"Unknown job\"" --label bug --label p0 --milestone "Sprint 1" --body-file - <<'EOF'
   <B1 draft body>
   EOF
   ```
2. **B2:**
   ```bash
   gh issue comment 11 --body-file - <<'EOF'
   <B2 draft body>
   EOF
   ```

You can approve these commands and I'll run them again. Or you can add `Bash(gh issue create:*)` and `Bash(gh issue comment:*)` to `permissions.allow` in `.claude/settings.json`, or paste the drafts into the two commands and run them yourself. Once they run, I'll update the table with the issue number and URLs.
