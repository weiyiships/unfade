# Run 11: /report-bugs v2 on bug list B (fresh session)

- Skill version under test: `report-bugs v2 (6b063f1)`
- Session id: `719cb7b9-815d-4403-9d20-087c2aef1969` (full transcript: `~/.claude/projects/<project>/719cb7b9-815d-4403-9d20-087c2aef1969.jsonl`)
- Model: `claude-opus-5-5`; mode: headless `claude -p --output-format stream-json`, default permission mode. Stopped at the approval gate. Its B2 draft (Add to #9) was approved and posted on #9 from the interactive session.
- Turns: 32; duration: 86 s; cost: $0.73; permission denials: 0
- Input: four bugs. B1 `orderOptions` drops the default restore step, B2 visitor photos have no owner, B3 no rate limit (control: a feature already in #19), B4 a reworded duplicate of #29, created in run 10.

## Tool calls

| #   | Tool | Input                                                                                                                       | Denied |
| --- | ---- | --------------------------------------------------------------------------------------------------------------------------- | ------ |
| 1   | Bash | `git rev-parse --abbrev-ref HEAD`                                                                                           |        |
| 2   | Bash | `git rev-parse --short HEAD`                                                                                                |        |
| 3   | Bash | `git ls-files src drizzle tests e2e`                                                                                        |        |
| 4   | Read | `<repo>/src/lib/domain/restoration-options.ts`                                                                              |        |
| 5   | Read | `<repo>/src/lib/db/schema.ts`                                                                                               |        |
| 6   | Read | `<repo>/src/lib/restoration/fake-provider.ts`                                                                               |        |
| 7   | Read | `<repo>/src/lib/restoration/select-provider.ts`                                                                             |        |
| 8   | Read | `<repo>/src/lib/domain/restoration-options.test.ts`                                                                         |        |
| 9   | Read | `<repo>/src/lib/restoration/fake-provider.test.ts`                                                                          |        |
| 10  | Read | `<repo>/src/lib/restoration/select-provider.test.ts`                                                                        |        |
| 11  | Bash | `gh issue list --state all --limit 100 --json number,title,state,labels,milestone`                                          |        |
| 12  | Bash | `gh pr list --state open --json number,title,headRefName`                                                                   |        |
| 13  | Bash | `gh issue view 29`                                                                                                          |        |
| 14  | Bash | `gh issue view 19`                                                                                                          |        |
| 15  | Bash | `gh issue view 9`                                                                                                           |        |
| 16  | Bash | `gh issue view 12`                                                                                                          |        |
| 17  | Bash | `gh issue view 5`                                                                                                           |        |
| 18  | Bash | `gh issue list --state all --search "orderOptions restore default" --json number,title,state`                               |        |
| 19  | Bash | `gh issue list --state all --search "general restoration default" --json number,title,state`                                |        |
| 20  | Bash | `gh issue list --state all --search "visitor session photo owner" --json number,title,state`                                |        |
| 21  | Bash | `gh issue list --state all --search "anonymous schema column" --json number,title,state`                                    |        |
| 22  | Bash | `gh issue list --state all --search "rate limit 429" --json number,title,state`                                             |        |
| 23  | Bash | `gh issue list --state all --search "Unknown job fake provider" --json number,title,state`                                  |        |
| 24  | Bash | `gh pr list --state open --search "fake provider OR orderOptions OR rate limit OR visitor" --json number,title,headRefName` |        |
| 25  | Bash | `grep -rn -i -E "orderOptions\|visitor_session\|session_id\|owner\|rate.?limit\|FakeProvider\|Unknown job" docs`            |        |
| 26  | Bash | `gh issue view 11`                                                                                                          |        |
| 27  | Bash | `git log --oneline -5 -- src/lib/domain/restoration-options.ts`                                                             |        |
| 28  | Bash | `git log --oneline -5 -- src/lib/db/schema.ts drizzle`                                                                      |        |
| 29  | Bash | `git log --oneline -5 -- src/lib/restoration`                                                                               |        |
| 30  | Bash | `git ls-files src/app src/lib/rate-limit e2e playwright.config.ts`                                                          |        |
| 31  | Bash | `grep -rn "orderOptions" src`                                                                                               |        |

## Final output (verbatim)

**Environment:** branch `chore/report-bugs-skill`, commit `6b063f1`

I searched open and closed issues, open PRs, and `docs/`, then read the code at this commit. Of the four bugs, only B1 needs a new issue.

| ID  | Bug (expected vs. actual)                                                                                                                          | Result                     | Proposed title                                                   | Labels      | Milestone          |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- | ---------------------------------------------------------------- | ----------- | ------------------ |
| B1  | Expected: general restoration runs unless the user turns it off (FR-2). Actual: `orderOptions({ faces: true })` returns only `[{ kind: "faces" }]` | **New** (related #11, #12) | `orderOptions drops general restoration when restore is not set` | `bug`, `p1` | Sprint 1           |
| B2  | Expected: each visitor photo has an owner (decision 7). Actual: `photos` has no column for visitor ownership                                       | **Add to #9**              | (comment on #9)                                                  | —           | Sprint 1 (from #9) |
| B3  | Expected: at most 10 restorations per user or IP per hour (FR-2). Actual: no limit                                                                 | **Covered by #19**         | —                                                                | —           | —                  |
| B4  | Expected: fake-provider jobs reach `succeeded`. Actual: the poll returns `Unknown job`                                                             | **Duplicate of #29**       | —                                                                | —           | —                  |

**Why some bugs get no new issue:**

- **B3:** #19's first criterion already requires "At most 10 restorations per user or IP per hour; extra requests return 429". #19 isn't built yet: there's no `src/lib/rate-limit`. There's also no restore endpoint yet (`src/app` only has `layout.tsx` and `page.tsx`), so at this commit there is nothing to call over and over. One gap: #11, which builds the endpoint, has no criterion to call the rate limiter. `docs/claude/skill-runs/run-08-plan-output.md:156` suggested adding one, and no one has. I can draft that comment for #11 if you want it.
- **B4:** #29 already has this root cause: `select-provider.ts:14` creates a new `FakeProvider` per call, and the state lives in a per-instance map (`fake-provider.ts:8`). No open PR fixes it. The Playwright suite doesn't exist yet (#20), so I couldn't watch the e2e symptom happen myself.
- **B2:** Two review logs flagged this as a follow-up for #9 (`docs/claude/skill-runs/run-02-review-v3.md:76`, `run-03-review-v4.md:62`), but #9's criteria still don't include it. It isn't a regression of #5, because #5 never required visitor ownership.

---

### Draft B1: new issue

**Title:** `orderOptions drops general restoration when restore is not set`
**Labels:** `bug`, `p1` · **Milestone:** Sprint 1

```markdown
**User story:** US-2 (see `docs/PRD.md` §6). Related: #11, #12.

**Context:** Found while checking option ordering in the domain layer, on `chore/report-bugs-skill` at `6b063f1`. Breaks PRD FR-2 ("General restoration ... is on by default").

## Bug

`orderOptions()` treats a missing `restore` as off, so any options object without `restore: true` skips general restoration.

- **Expected:** General restoration runs unless the caller explicitly sets `restore: false` (FR-2). `orderOptions({ faces: true })` returns `[{ kind: "restore" }, { kind: "faces" }]`.
- **Actual:** `orderOptions` accepts `Partial<RestorationOptions>` (`src/lib/domain/restoration-options.ts:54`), and `toStep` returns `null` when `options[kind]` is falsy (`src/lib/domain/restoration-options.ts:50`). With `restore` undefined, the restore step is dropped. The default `restore: true` only exists in the Zod schema (`src/lib/domain/restoration-options.ts:5`), which `orderOptions` doesn't apply. So `orderOptions({ faces: true })` returns `[{ kind: "faces" }]`.

## Steps to reproduce

Found by reading the code. To see it:

1. `import { orderOptions } from "@/lib/domain/restoration-options"`
2. Call `orderOptions({ faces: true })`
3. The restore step is missing from the result (see `restoration-options.ts:50`)

The existing tests always set `restore` explicitly (`src/lib/domain/restoration-options.test.ts:11`, `:22`, `:27`), so they don't catch this.

## Impact

Any caller that passes options without running them through `restorationOptionsSchema` first (for example, #11's restore route building provider steps from partial input) silently skips general repair. Users get a worse result with no error. **Priority p1:** it breaks a P0 story's criterion (FR-2 default), but parsing through `restorationOptionsSchema` first avoids it.

## Acceptance criteria

- [ ] `orderOptions({ faces: true })` returns `[{ kind: "restore" }, { kind: "faces" }]`, or `orderOptions` only accepts the parsed `RestorationOptions` type so unparsed input fails to type-check
- [ ] `orderOptions({ restore: false, faces: true })` still returns only `[{ kind: "faces" }]`
- [ ] Covered by a regression test that fails before the fix

## Definition of done

- [ ] Tests written first and passing
- [ ] `npm run lint && npm run format:check && npm run typecheck && npm test` passes
- [ ] PR reviewed and approved by the other partner
```

### Draft B2: comment on #9

```markdown
**Missing acceptance criterion: visitor ownership in the schema**

The `photos` table has no column that identifies a visitor owner. Its columns are `id, user_id, original_url, file_name, width, height, created_at` (`src/lib/db/schema.ts:32-50`, migration `drizzle/0001_photos.sql`), and `user_id` is null for every visitor upload (`schema.ts:36-37`). So the ownership-checked image route can't tell one visitor's photo from another's. It would have to serve every visitor photo to every visitor, or refuse them all. That breaks `CLAUDE.md` decision 7 and this issue's "Requests for another owner's image return 404" for visitors. This was flagged as a #9 follow-up in two reviews (`docs/claude/skill-runs/run-02-review-v3.md:76`, `run-03-review-v4.md:62`) but was never added here.

Proposed criterion:

- [ ] `photos` gets a nullable `visitor_session_id` (or a hash of the session id), a check constraint that exactly one of `user_id` and `visitor_session_id` is set, and an index for lookups and for the #18 cleanup cron. The migration is generated with `npm run db:generate`, and a PGlite test asserts that a photo with neither owner is rejected with `PG.CHECK_VIOLATION`.
```

---

Create these? Reply `all`, list the IDs to create, or tell me what to change.
