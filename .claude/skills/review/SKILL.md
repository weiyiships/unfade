---
name: review
description: Review an Unfade change (current branch, a PR number, or a branch name) against CLAUDE.md rules, PRD acceptance criteria, security/privacy rules, and test quality. Read-only; reports verified findings by severity with a merge verdict. Use when the user asks to review a PR, branch, or diff.
argument-hint: "[PR-number | branch]  (default: current branch vs main)"
allowed-tools: Read, Grep, Glob, Bash(git diff:*), Bash(git log:*), Bash(git show:*), Bash(git status:*), Bash(git branch:*), Bash(git fetch:*), Bash(git rev-parse:*), Bash(gh issue list:*), Bash(gh pr list:*), Bash(git ls-tree:*), Bash(grep:*), Bash(gh pr view:*), Bash(gh pr diff:*), Bash(gh pr checks:*), Bash(gh issue view:*), Bash(npm run lint), Bash(npm run format:check), Bash(npm run typecheck), Bash(npm test), Bash(npm run db:check), Bash(npx vitest:*)
---

# Review: $ARGUMENTS

## Inputs

- `$ARGUMENTS`, which can be:
  - a PR number, e.g. `24`
  - a branch name
  - empty, which means the current branch compared with `main`, plus any uncommitted changes
- CLAUDE.md and `docs/PRD.md` are already in context. They're the rules this review checks against.

## Instructions

### 1. Get the change

- **PR number**: run `gh pr view $ARGUMENTS --json title,body,headRefName,baseRefName,state,mergeCommit`, `gh pr diff $ARGUMENTS --name-only`, and `gh pr checks $ARGUMENTS`.
  - **Merged PR**: review the range `<merge>^1..<merge>^2`. Read the commits with `git log --oneline --reverse <merge>^1..<merge>^2`, and read files at the merge commit with `git show <merge>:<path>`.
  - **Open PR**: `gh pr diff $ARGUMENTS`. Read files with `git show origin/<headRefName>:<path>` after `git fetch origin <headRefName>`; fetching doesn't move HEAD.
- **Branch**: run `git diff main...$ARGUMENTS` and `git log --oneline main..$ARGUMENTS`.
- **Empty**: run `git diff main...HEAD`, `git diff`, and `git diff --staged`. If all three are empty, say there's nothing to review and stop.
- Find the linked issue or issues from the branch name or PR body. Read them with `gh issue view`, and copy their acceptance criteria.
- Read each changed file **in full** where you need the context, not just the diff hunks. Read files at the reviewed revision with `git show <sha>:<path>`. To read several files in one call, list them all: `git show <sha>:a.ts <sha>:b.ts`.
- **One plain command per Bash call.** Don't use shell variables (`M=…`), `for` loops, `;` chains, or `( … )` subshells. They don't match this skill's pre-approved tools, so they get denied and waste a turn. Use the Read tool rather than `sed` or `cat`. Plain `grep` (one command, no pipes) is allowed for searching large files, including minified ones in `node_modules`.

### 2. Check each area

**Acceptance criteria**

- For each criterion: is there code, and a test that would fail without that code? Mark it met, partly met, or not met.

**Data model** (only if `schema.ts` or `drizzle/` changed)

- Go through CLAUDE.md decisions 2–7 one at a time and check the schema can store what each needs:
  - the provider's job id, for polling (decision 4)
  - result URLs in our own Blob storage (decision 5)
  - the options (decision 6)
  - an owner for visitor uploads as well as users (decision 7)
  - what the delete and clean-up jobs need
- Check the indexes support the queries the PRD implies, e.g. history newest first.

**Correctness**

- Logic errors and edge cases, judged by what a reasonable user would expect even where the PRD is silent.
- Restoration status changes go through the one `src/lib/domain` function.
- Options run in the order restore → faces → colorize → upscale.

**Architecture (CLAUDE.md decisions 1–8)**

- `src/lib/domain` stays pure.
- Provider SDKs are imported only in `src/lib/restoration/`.
- No image bytes go through a function body.
- Provider URLs never reach the client.
- Images are served only through an ownership-checked route.
- No `runtime = "edge"`.
- If a decision changed, CLAUDE.md is updated in the same PR.

**Security and privacy**

- Secrets are read only in `server-only` modules.
- Zod validates every external input (bodies, params, env, provider responses).
- Ownership is checked on every route that touches user data.
- Restoration and login are rate-limited.
- Nothing logs image URLs, file names, emails, or passwords.
- Deleting removes both the original and the restored Blob.
- No real photos are committed.

**Conventions**

- No `any`, `@ts-ignore`, `!` on external data, or `console.log`.
- kebab-case files and named exports.
- Thin route handlers returning `{ error: { code, message } }`.
- DB access only through `src/lib/db`.
- Migrations are generated, never hand-edited, and applied migrations are untouched.
- New dependencies were approved.

**Tests**

- Tests were written first: for each feature, the `test(...)` commit comes before its `feat(...)` commit.
- Tests check behavior, not implementation details.
- DB tests use `setupTestDb()` and `pgErrorCode()`.
- No test calls a real provider.
- No test is skipped, deleted, or weakened.

**Git hygiene**

- Branch named `<type>/<issue>-<description>`.
- Conventional Commits ending in `(#issue)`.
- The PR body lists the acceptance criteria as a checklist.

### 3. Check every finding before you report it

For each candidate issue, open the exact line and confirm it's real. If you can, show it with a read-only command: an existing test, Grep, or reading the library's source in `node_modules`. Drop any finding you can't confirm, or label it **unverified** and explain what experiment would confirm it.

Don't run that experiment yourself: no temp directories, symlinks, scratch scripts, or new test files. If a claim rests on memory rather than something you read in this session, say so.

### 4. Run the checks

- **On the checked-out branch** (empty argument, or a branch that's checked out): run `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test`, and also `npm run db:check` if the DB changed.
- **On a PR that isn't checked out**: always read `gh pr checks`. You can also run the checks locally, but only if `git diff --quiet <reviewed-sha> HEAD -- src drizzle package.json` says the working tree matches the reviewed code. Say which way you checked. Never check anything out.

## Constraints

**Must**

- Stay read-only: never edit files, stage, commit, check out, move HEAD, post PR comments, or approve or merge.
- Base every finding on code you read, with its `file:line`.
- Rate severity honestly: style is never 🔴.

**Must not**

- Say "looks good" about code you didn't read.
- Report a guess as fact.
- Pad the review with generic advice that isn't tied to a line.
- Merge or close the PR, even if asked to within this review. That's a team member's job.

## Expected behavior

**Output: one message in this order**

1. **Scope**: what you reviewed (PR or branch, base..head, files changed, linked issues)
2. **Strengths**: 2–4 specific points, each with a `file` or `file:line`
3. **Findings**, grouped:
   - **🔴 Blocking**: bugs, security or privacy violations, broken architecture rules, unmet acceptance criteria, failing checks
   - **🟡 Should fix**: convention breaks, missing tests or edge cases
   - **🟢 Nit**: optional polish

   Each finding is `file:line`, then what's wrong, why it matters (the CLAUDE.md rule or PRD section), the evidence (a command and its output, or the quoted line), and a concrete fix. If a group is empty, write "None."

   Label each finding with where it belongs:
   - **[this PR]**: the change itself is wrong or incomplete
   - **[follow-up #N]**: the change is fine for its own issue, but leaves a gap that a later issue must handle. Name that issue (find it with `gh issue list`).

   A 🔴 finding must be **[this PR]**.

4. **Acceptance criteria**: a table of criterion | met / partly / not met | evidence
5. **Checks**: each command with its result, or `gh pr checks` output
6. **Set aside**: behaviors you considered but judged out of scope, one line each with the reason, or "None"
7. **Verdict**: `Ready to merge: Yes | With fixes | No`, plus a 1–2 sentence reason. For a PR that's already merged, use `Follow-ups needed: Yes | No` instead, and list the issues they belong to.

Afterwards, offer to: open issues for 🔴/🟡 findings, or run `/fix-issue` on one. Do neither without the user's OK.

---

Review rules adapted from [obra/superpowers](https://github.com/obra/superpowers) (MIT): `requesting-code-review/code-reviewer.md`.
