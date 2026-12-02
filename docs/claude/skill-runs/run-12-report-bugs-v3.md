# Run 12: /report-bugs v3 on bug list B (fresh session, then resumed with "B1")

- Skill version under test: `report-bugs v3 (da0c21a)`
- Session id: `119fc0d0-97fd-4e32-a4e3-b11d3b85a8ee` (full transcript: `~/.claude/projects/<project>/119fc0d0-97fd-4e32-a4e3-b11d3b85a8ee.jsonl`)
- Model: `claude-opus-5-5`; mode: headless `claude -p --output-format stream-json`, default permission mode, then `claude -p --resume <id> "B1"`. The `ask` rule blocked the create, so the approved B1 draft was posted from the interactive session with the skill's exact body: #30.
- Turns: 39; duration: 118 s; cost: $0.99 (cumulative across the resume); permission denials: 1
- Same input as run 11, to confirm the v3 changes.

## Tool calls

| #   | Tool | Input                                                                                                                                                   | Denied |
| --- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| 1   | Bash | `git rev-parse --abbrev-ref HEAD`                                                                                                                       |        |
| 2   | Bash | `git rev-parse --short HEAD`                                                                                                                            |        |
| 3   | Bash | `git fetch origin main`                                                                                                                                 |        |
| 4   | Bash | `git ls-files src drizzle tests e2e`                                                                                                                    |        |
| 5   | Read | `<repo>/src/lib/domain/restoration-options.ts`                                                                                                          |        |
| 6   | Read | `<repo>/src/lib/db/schema.ts`                                                                                                                           |        |
| 7   | Read | `<repo>/src/lib/restoration/fake-provider.ts`                                                                                                           |        |
| 8   | Read | `<repo>/src/lib/restoration/select-provider.ts`                                                                                                         |        |
| 9   | Read | `<repo>/src/lib/domain/restoration-options.test.ts`                                                                                                     |        |
| 10  | Read | `<repo>/src/lib/restoration/fake-provider.test.ts`                                                                                                      |        |
| 11  | Read | `<repo>/src/lib/restoration/select-provider.test.ts`                                                                                                    |        |
| 12  | Bash | `git ls-files`                                                                                                                                          |        |
| 13  | Bash | `gh issue list --state all --limit 100 --json number,title,state,labels,milestone`                                                                      |        |
| 14  | Bash | `gh pr list --state open --json number,title,headRefName`                                                                                               |        |
| 15  | Bash | `gh api repos/weiyiships/unfade/milestones`                                                                                                             |        |
| 16  | Bash | `gh issue view 29`                                                                                                                                      |        |
| 17  | Bash | `gh issue view 19`                                                                                                                                      |        |
| 18  | Bash | `gh issue view 9`                                                                                                                                       |        |
| 19  | Bash | `gh issue view 12`                                                                                                                                      |        |
| 20  | Bash | `gh issue view 5`                                                                                                                                       |        |
| 21  | Bash | `gh issue view 11`                                                                                                                                      |        |
| 22  | Bash | `gh issue view 11 --comments`                                                                                                                           |        |
| 23  | Bash | `grep -rn -i -E "orderOptions\|restore.*default\|visitor\|session_id\|owner\|rate.?limit\|Unknown job\|FakeProvider" docs/plans docs/claude/skill-runs` |        |
| 24  | Bash | `git diff --stat origin/main -- src/lib/domain/restoration-options.ts src/lib/db/schema.ts drizzle src/lib/restoration`                                 |        |
| 25  | Bash | `git log --oneline -5 -- src/lib/domain/restoration-options.ts`                                                                                         |        |
| 26  | Bash | `gh issue list --state all --search "orderOptions default restore" --json number,title,state`                                                           |        |
| 27  | Bash | `gh issue list --state all --search "general restoration on by default" --json number,title,state`                                                      |        |
| 28  | Bash | `gh issue list --state all --search "visitor session owner photos" --json number,title,state`                                                           |        |
| 29  | Bash | `gh issue list --state all --search "rate limit restoration" --json number,title,state`                                                                 |        |
| 30  | Bash | `gh issue list --state all --search "Unknown job FakeProvider" --json number,title,state`                                                               |        |
| 31  | Bash | `gh pr list --state open --search "rate limit OR visitor OR FakeProvider OR options" --json number,title,headRefName`                                   |        |
| 32  | Bash | `git branch -a`                                                                                                                                         |        |
| 33  | Bash | `gh pr view 28 --json files`                                                                                                                            |        |
| 34  | Read | `<repo>/drizzle/0001_photos.sql`                                                                                                                        |        |
| 35  | Bash | `gh pr diff 28 -- src/lib/db/schema.ts drizzle/0003_fk_indexes.sql`                                                                                     |        |
| 36  | Bash | `git diff origin/main origin/chore/mcp-postgres-server -- src/lib/db/schema.ts drizzle/0003_fk_indexes.sql`                                             |        |

## Output at the approval gate (verbatim)

Here's what I found. Only one of the four bugs needs a new issue.

**Environment:** checked on branch `chore/report-bugs-skill` at commit `da0c21a`. None of the cited files differ from `origin/main` (`restoration-options.ts`, `schema.ts`, `drizzle/`, `src/lib/restoration/`), so every result below is the same on `main`. At this commit, `src/app` holds only the starter `layout.tsx` and `page.tsx`. There are no route handlers, no restore endpoint and no Playwright setup yet.

| ID  | Bug (expected vs. actual)                                                                                                                | Result               | Proposed title                                              | Labels      | Milestone |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | ----------------------------------------------------------- | ----------- | --------- |
| B1  | Expected: general restore runs when the caller doesn't set it (FR-2). Actual: `orderOptions({ faces: true })` returns only `[faces]`     | **New**              | `orderOptions drops general restore when restore isn't set` | `bug`, `p1` | Sprint 1  |
| B2  | Expected: only the visitor who uploaded a photo can load it (decision 7, #9). Actual: `photos` has no column for the visitor who owns it | **Covered by #9**    | n/a                                                         | n/a         | n/a       |
| B3  | Expected: at most 10 restorations per user or IP per hour (FR-2). Actual: no limit                                                       | **Covered by #19**   | n/a                                                         | n/a         | n/a       |
| B4  | Expected: fake-provider jobs finish when polled. Actual: polls return `Unknown job`                                                      | **Duplicate of #29** | n/a                                                         | n/a         | n/a       |

**Why nothing is drafted for B2–B4:**

- **B2, covered by #9:** confirmed at `src/lib/db/schema.ts:32-50` and `drizzle/0001_photos.sql:1-11`. The only owner column is `user_id`, and it's null for visitors. #9 isn't built, and its criterion "Requests for another owner's image return 404" can't be met for visitors without this. Reviews already logged it as a #9 follow-up, with a proposed `visitor_session_id` column and a check that exactly one owner is set (`docs/claude/skill-runs/run-02-review-v3.md:76-81`, `run-03-review-v4.md:62-65`). That fix was never written into #9 itself. If you want it spelled out there, I can draft an "Add to #9" comment. Open PR #28 changes `schema.ts` but only adds indexes, so it doesn't fix this.
- **B3, covered by #19:** criterion 1 of #19 is "At most 10 restorations per user or IP per hour; extra requests return 429". #19 isn't built: there's no rate-limit code at this commit, only unmerged plans in `docs/claude/skill-runs/run-07-*` and `run-08-*`. But I couldn't reproduce "I can call it as often as I want" here, because there's no restore endpoint yet (#11 isn't built). **Question:** which branch or deployment were you calling? If it has a restore route, the bug is real there, but it's still covered by #19. The `run-08` plan also suggested adding a "call the rate limiter" item to #11's checklist. That never happened, and #11 has no such criterion today.
- **B4, duplicate of #29:** #29 describes exactly this problem. `selectProvider()` creates a new `FakeProvider` on every call (`src/lib/restoration/select-provider.ts:14`), so the job lookup map (`fake-provider.ts:8`) is empty on the next request and `getStatus` falls through to `Unknown job` (`fake-provider.ts:25`). No open PR fixes it. There's also no Playwright config at this commit (#20 isn't built). If you ran e2e on an unpushed branch, the root cause is the same, so no new issue.

---

### Draft B1: `orderOptions drops general restore when restore isn't set`

Labels: `bug`, `p1` · Milestone: Sprint 1

```markdown
**User story:** US-3 (see `docs/PRD.md` §6). Related: #12, #11.

**Context:** Found while checking restoration option ordering, on `chore/report-bugs-skill` at `da0c21a` (same on `main`). Breaks PRD FR-2 ("General restoration ... is on by default") and makes `orderOptions` disagree with `restorationOptionsSchema`, which defaults `restore` to `true`.

## Bug

`orderOptions` accepts a partial options object and treats a missing `restore` as off, so general restoration is left out of the pipeline unless the caller sets it explicitly.

- **Expected:** When `restore` isn't given, general restoration is on (FR-2), the same default as `restorationOptionsSchema` (`src/lib/domain/restoration-options.ts:5`). `orderOptions({ faces: true })` returns `[{ kind: "restore" }, { kind: "faces" }]`. Only an explicit `restore: false` drops it.
- **Actual:** `orderOptions` takes `Partial<RestorationOptions>` (`src/lib/domain/restoration-options.ts:53-55`), and `toStep` keeps a step only if `options[kind]` is truthy (`src/lib/domain/restoration-options.ts:50`). A missing `restore` is `undefined`, so it is dropped. `orderOptions({ faces: true })` returns `[{ kind: "faces" }]`.

## Steps to reproduce

Found by reading the code. To see it:

1. `import { orderOptions } from "@/lib/domain/restoration-options"`
2. `orderOptions({ faces: true })` returns `[{ kind: "faces" }]` by the logic at `restoration-options.ts:50`, not `[{ kind: "restore" }, { kind: "faces" }]`
3. Compare `restorationOptionsSchema.parse({ faces: true })`, which gives `restore: true`

The existing tests (`src/lib/domain/restoration-options.test.ts:8-29`) always set `restore` explicitly, so they don't catch this.

## Impact

Any caller that passes request or form options to `orderOptions` without parsing them first sends the job without general restoration. That's the flow #11 builds. **Priority p1:** it breaks the FR-2 default for a P0 story, but parsing through `restorationOptionsSchema` first avoids it, and no route calls `orderOptions` yet.

## Acceptance criteria

- [ ] `orderOptions` can't produce a pipeline without `restore` unless `restore: false` was passed, either by applying the schema default or by accepting only parsed `RestorationOptions`
- [ ] `orderOptions({ faces: true })` (or its parsed equivalent) yields `restore → faces`
- [ ] `restore: false` with another option still drops the restore step
- [ ] Covered by a regression test that fails before the fix

## Definition of done

- [ ] Tests written first and passing
- [ ] `npm run lint && npm run format:check && npm run typecheck && npm test` passes
- [ ] PR reviewed and approved by the other partner
```

---

Create these? Reply `all`, list the IDs to create, or tell me what to change. (Only B1 can be created. For B2, say if you also want the "Add to #9" comment drafted, and for B3, tell me where you saw no limit.)

## Tool calls after resume 1

| #   | Tool | Input                                                                                                                                                                          | Denied |
| --- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------ |
| 1   | Bash | `gh issue create --title "orderOptions drops general restore when restore isn't set" --label bug --label p1 --milestone "Sprint 1" --body-file - <<'EOF' ⏎ <draft body> ⏎ EOF` | ❌     |

## Final output after resume (verbatim)

I didn't create B1. This session can't answer permission prompts, so `gh issue create` was blocked by the repo's `ask` rule. That rule is a deliberate team gate, so I didn't retry or try another way.

| ID  | Bug                                                        | Result                                                  | Title                                                       | Labels      | Milestone |
| --- | ---------------------------------------------------------- | ------------------------------------------------------- | ----------------------------------------------------------- | ----------- | --------- |
| B1  | `orderOptions({ faces: true })` leaves out general restore | **Not created** (approved, but the command was blocked) | `orderOptions drops general restore when restore isn't set` | `bug`, `p1` | Sprint 1  |
| B2  | Visitor photos have no owner column                        | Covered by #9                                           | n/a                                                         | n/a         | n/a       |
| B3  | No rate limit on restore                                   | Covered by #19                                          | n/a                                                         | n/a         | n/a       |
| B4  | Fake provider polls return `Unknown job`                   | Duplicate of #29                                        | n/a                                                         | n/a         | n/a       |

**Command that still needs to run:** the single `gh issue create` below. In an interactive Claude Code session, reply `B1` again and approve the prompt. Or run it yourself, with the B1 draft body from my previous message saved as `b1.md`:

```bash
gh issue create --title "orderOptions drops general restore when restore isn't set" --label bug --label p1 --milestone "Sprint 1" --body-file b1.md
```
