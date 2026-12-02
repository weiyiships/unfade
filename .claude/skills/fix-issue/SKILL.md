---
name: fix-issue
description: Fix a bug from a GitHub issue in Unfade end to end — read the issue, reproduce it with a failing test, fix it, verify, and commit on an issue branch. Use when the user asks to fix an issue or bug by number (e.g. "/fix-issue 31", "fix #31").
argument-hint: <issue-number>
---

# Fix issue #$ARGUMENTS

Follow CLAUDE.md throughout. This skill only adds the order of work.

## 1. Understand

- `gh issue view $ARGUMENTS --comments`. If no number was given, ask for one; don't guess.
- Restate the bug in one or two sentences: expected vs. actual behavior, and the PRD section / acceptance criterion it violates (check `docs/PRD.md`).
- If the issue is really a new feature, say so and suggest `/add-feature` instead.
- If the issue is ambiguous or you can't tell what "fixed" means, ask before writing code.

## 2. Branch

- `git status` must be clean; if not, stop and ask.
- From an up-to-date `main`: `git switch main && git pull` (ask if pull needs permission), then `git checkout -b fix/$ARGUMENTS-<short-kebab-description>`.

## 3. Find the root cause (no fixes yet)

**Iron law: no fix without a root-cause investigation first.** A fix for the symptom only is a failure.

1. **Read the errors fully**: the whole stack trace, line numbers, and error codes (e.g. the `PG` codes in `src/lib/db/pg-error.ts`).
2. **Reproduce it reliably.** If you can't reproduce it, gather more data. Don't guess.
3. **Check recent changes**: `git log --oneline -15 -- <paths>` and `git diff` on the files involved.
4. **Trace the bad value back to where it starts.** Follow the layers in order: UI → route handler → `src/lib/*` → DB or provider. Business-rule bugs usually start in `src/lib/domain`, DB bugs in `src/lib/db`, and provider bugs in `src/lib/restoration`. Fix the bug where it starts, not where it shows up.
5. **Compare with code that works**: find similar code in the repo that works and list every difference.
6. **State one hypothesis**: "X is the root cause because Y." Test it with the smallest possible change, one variable at a time.

Stop and go back to step 1 if you catch yourself thinking "just try X", "quick fix for now", or "probably X", or proposing several changes at once.

## 4. Red: reproduce with a failing test

- Write the smallest test that fails because of the bug, colocated as `*.test.ts(x)`.
- DB-touching tests use `setupTestDb()` (PGlite); provider tests use `FakeProvider` or fixtures. Never a real AI provider.
- Run it (`npx vitest run <file>`) and confirm it fails **for the right reason**. Show the failure output.
- Commit: `test(<scope>): add failing test for <bug> (#$ARGUMENTS)`

## 5. Green: fix

- Make one minimal change that fixes the root cause. No "while I'm here" changes and no bundled refactors.
- If a schema change is needed: edit `src/lib/db/schema.ts`, run `npm run db:generate`, never edit an applied migration.
- **Prove the regression test works**: the test passes with the fix, fails when you temporarily revert the fix, and passes again when you restore it.
- **If the fix doesn't work**, don't stack another fix on top of it. Go back to step 3 with what you learned. **After 3 failed fixes, stop**: the architecture is probably the problem, so discuss it with the user before trying a fourth.
- Commit: `fix(<scope>): <what was fixed> (#$ARGUMENTS)`

## 6. Verify (definition of done)

Run and show results of:

```bash
npm run lint && npm run format:check && npm run typecheck && npm test
```

Also run `npm run db:check` if anything under `src/lib/db` or `drizzle/` changed. If anything fails, fix it — never skip, delete, or weaken a test.

**Evidence before claims:** only say "fixed" or "passing" if you ran the command in this turn, read its output and exit code, and the output shows it. Words like "should", "probably", and "seems to" mean you haven't verified yet.

---
Debugging and verification rules adapted from [obra/superpowers](https://github.com/obra/superpowers) (MIT): `systematic-debugging`, `verification-before-completion`.

## 7. Report

Summarize: root cause, the fix, the test that guards it, and the commands you ran with their results. Ask whether to push and open a PR (pushing and `gh pr create` need the user's OK). If they say yes, the PR body has a `Fixes #$ARGUMENTS` line and the issue's acceptance criteria as a checklist.
