---
name: fix-issue
description: Fix a bug from a GitHub issue in Unfade end to end — read the issue, find the root cause, reproduce it with a failing test, fix it, verify, and commit on a fix branch. Use when the user asks to fix an issue or bug by number (e.g. "/fix-issue 31", "fix #31").
argument-hint: <issue-number>
allowed-tools: Read, Grep, Glob, Edit, Write, Bash(gh issue view:*), Bash(git status:*), Bash(git diff:*), Bash(git log:*), Bash(git show:*), Bash(git switch:*), Bash(git checkout -b:*), Bash(git pull:*), Bash(git add:*), Bash(git commit:*), Bash(git branch:*), Bash(grep:*), Bash(npm run lint), Bash(npm run format), Bash(npm run format:check), Bash(npm run typecheck), Bash(npm test), Bash(npm run db:check), Bash(npm run db:generate), Bash(npx vitest:*)
---

# Fix issue #$ARGUMENTS

## Inputs

- `$ARGUMENTS`: a GitHub issue number. If it's empty or not a number, ask for one and stop. Don't guess.
- CLAUDE.md and `docs/PRD.md` are already in context and take precedence over this skill.

## Instructions

### 1. Understand the issue

- Run `gh issue view $ARGUMENTS --comments`.
- Restate the bug in 1–2 sentences: **expected** vs. **actual** behavior, and the PRD section or acceptance criterion it breaks.
- If it's really a new feature (no existing behavior is wrong), say so, suggest `/add-feature $ARGUMENTS`, and stop.
- If "fixed" can't be defined from the issue, ask the user and stop.

### 2. Branch

- `git status` must be clean. If it isn't, show the changes, ask what to do, and stop.
- `git switch main && git pull`, then `git checkout -b fix/$ARGUMENTS-<short-kebab-description>`.

### 3. Find the root cause (no fixes yet)

1. Read the errors fully: stack traces, line numbers, and error codes (e.g. the `PG` codes in `src/lib/db/pg-error.ts`).
2. Reproduce it reliably, **inside a test**, not by changing the machine:
   - Use a temp folder created by the test (`fs.mkdtempSync(path.join(os.tmpdir(), …))`), PGlite, `FakeProvider`, or an injected `env` object.
   - Never create, write, or read `.env*` files to reproduce a bug.
   - Never run `npm run db:migrate`, `vercel`, or any command that reaches a real database, Blob store, or AI provider.

   If you can only reproduce it that way, say what the user would have to run by hand and continue with a test. If you can't reproduce it at all, gather more data. Don't guess.

3. Check recent changes: `git log --oneline -15 -- <paths>` and `git diff` on the files involved.
4. Trace the bad value back to where it starts: UI → route handler → `src/lib/*` → DB or provider. Business-rule bugs usually start in `src/lib/domain`, DB bugs in `src/lib/db`, and provider bugs in `src/lib/restoration`.
5. Compare with similar code in the repo that works, and list every difference.
6. Write down **one** hypothesis: "X is the root cause because Y."

### 4. Red: a failing test that reproduces the bug

- If the code can't be tested as it is (for example it reads `process.env` or `process.argv` directly), first add a seam that doesn't change behavior: inject the value as a parameter. Run `npm test` to show it's still green, and commit it on its own as `refactor(<scope>): … (#$ARGUMENTS)`. The 🔴 commit contains **only** test files.
- Write the smallest test that fails _because of the bug_, colocated as `*.test.ts(x)`.
- Tests that touch the DB use `setupTestDb()`. Provider tests use `FakeProvider` or HTTP fixtures.
- Run `npx vitest run <file>`. Show the failing output and explain why it's the right failure, not an import or typo error.
- Commit: `test(<scope>): add failing test for <bug> (#$ARGUMENTS)`

### 5. Green: fix the root cause

- Make one minimal change at the root cause.
- If the schema must change: edit `src/lib/db/schema.ts`, then run `npm run db:generate`.
- Prove the regression test works: it passes with the fix, **fails** with the fix temporarily reverted, and passes again when you restore it. Show all three results.
- If the fix doesn't work, go back to step 3 with the new evidence. **After 3 failed fixes, stop** and discuss the design with the user.
- Commit: `fix(<scope>): <what was fixed> (#$ARGUMENTS)`

### 6. Verify

```bash
npm run lint && npm run format:check && npm run typecheck && npm test
npm run db:check   # only if src/lib/db or drizzle/ changed
```

### 7. Report and hand off

Report in the format under **Expected behavior**, then ask whether to push and open a PR. If the user says yes, the PR body has a `Fixes #$ARGUMENTS` line, the acceptance criteria as a checklist, and the root-cause explanation.

## Constraints

**Must**

- Find the root cause before changing any non-test code.
- Commit a failing test before the fix, so the git history shows red → green.
- Run every check in this session and read its output and exit code before claiming it passes.
- Ask before pushing, opening a PR, adding a dependency, or running `db:migrate`.

**Must not**

- Fix more than one thing, or add "while I'm here" refactors or features.
- Skip, delete, or weaken any existing test, or loosen a lint, type, or Zod rule to make the bug go away.
- Edit an applied migration or anything in `drizzle/meta/`.
- Create, write, or read `.env*` files.
- Run `db:migrate`.
- Call a real AI provider, database, or Blob store.
- Commit to `main`, force-push, or merge.
- Chain commands with `;` / `echo` or wrap them in subshells. Use one plain command per Bash call, because chained commands don't match the pre-approved tools.
- Use "should", "probably", or "seems to" about results you haven't verified.

## Expected behavior

**Stops early when:** there's no or an invalid issue number, the issue is a feature, it's unclear what "fixed" means, the tree is dirty, or 3 fixes have failed. Each stop ends with a clear question to the user.

**On success, the final message contains, in order:**

1. **Bug**: expected vs. actual, in one line
2. **Root cause**: `file:line`, and why it happened
3. **Fix**: what changed and why that's the root cause rather than the symptom
4. **Regression test**: its name and file, plus the pass / fail-without-fix / pass evidence
5. **Checks**: each command with ✅ or ❌ and the test count
6. **Commits**: the output of `git log --oneline main..`
7. **Next**: "Push and open a PR?"

---

Debugging and verification rules adapted from [obra/superpowers](https://github.com/obra/superpowers) (MIT): `systematic-debugging`, `verification-before-completion`.
