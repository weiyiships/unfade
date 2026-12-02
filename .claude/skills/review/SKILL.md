---
name: review
description: Review an Unfade change (current branch, a PR number, or staged changes) against CLAUDE.md rules, PRD acceptance criteria, security/privacy rules, and test quality. Read-only; reports findings by severity. Use when the user asks to review a PR, branch, or diff.
argument-hint: "[PR-number | branch]  (default: current branch vs main)"
allowed-tools: Read, Grep, Glob, Bash(git diff:*), Bash(git log:*), Bash(git show:*), Bash(git status:*), Bash(gh pr view:*), Bash(gh pr diff:*), Bash(gh pr checks:*), Bash(gh issue view:*), Bash(npm run lint), Bash(npm run format:check), Bash(npm run typecheck), Bash(npm test), Bash(npm run db:check), Bash(npx vitest:*)
---

# Review: ${ARGUMENTS:-current branch}

This is a **read-only** review. Don't edit files, commit, or post comments unless the user asks afterwards. Don't move HEAD or change the index. To look at a different revision, use `git show <sha>:<path>`. Running the checks on a PR you haven't checked out needs the user's OK first, and then a separate `git worktree add`.

**The spec is a vision, not a complete list.** If the PRD says nothing about an input (an empty file, a double click on Restore, an expired cookie), judge by what a reasonable user would expect. The PRD saying nothing doesn't make breaking acceptable.

## 1. Get the change

- PR number: `gh pr view $ARGUMENTS`, `gh pr diff $ARGUMENTS`, `gh pr checks $ARGUMENTS`.
- Branch name: `git diff main...$ARGUMENTS`, `git log --oneline main..$ARGUMENTS`.
- Nothing given: `git diff main...HEAD` plus `git diff` / `git diff --staged` for uncommitted work.
- Find the linked issue (branch name `<type>/<issue>-…` or the PR body) and read its acceptance criteria with `gh issue view`, plus the PRD section.
- Read changed files in full where context matters, not just the hunks.

## 2. Checklist

**Correctness and acceptance criteria**
- Does each acceptance criterion have code *and* a test? Mark each one met, partly met, or missing.
- Logic bugs, unhandled edge cases, wrong status transitions (`queued → processing → succeeded | failed` only through the `src/lib/domain` function), option order restore → faces → colorize → upscale.

**Architecture (CLAUDE.md decisions 1–8)**
- `src/lib/domain` stays pure (no Next.js, DB, or provider imports).
- Provider SDKs imported only inside `src/lib/restoration/`.
- No image bytes through a function body; uploads go direct to Blob with type and size enforced at the token route.
- Provider URLs never reach the client; results are copied to private Blob.
- Images served only through an ownership-checked route.
- No `runtime = "edge"`.
- If an architecture decision changed, CLAUDE.md is updated in the same PR.

**Security and privacy**
- Secrets only in modules with `import "server-only"`.
- Zod validation on every external input (body, params, env, provider response).
- Auth/ownership checks on every route touching user data.
- Rate limits on restoration and login.
- Nothing logged about image URLs, file names, emails, or passwords.
- Delete paths remove both original and restored Blobs.
- No real photos committed.

**Conventions**
- No `any`, `@ts-ignore`, `!` on external data, or `console.log`.
- kebab-case files, named exports, Server Components unless interactive.
- Thin route handlers with `{ error: { code, message } }` and correct status codes.
- DB access only via `src/lib/db`.
- Migrations generated (not hand-edited), applied migrations untouched.
- Mobile-first 375px, light and dark tokens, not stock shadcn.
- New dependencies were approved.

**Tests**
- Tests were written first: check that the git history has `test(...)` commits before `feat(...)`.
- Tests assert behavior, not implementation.
- DB tests use `setupTestDb()` and `pgErrorCode()`.
- No real provider calls.
- No skipped, deleted, or weakened tests.
- Domain coverage is near 95%.

**Git hygiene**
- Branch name `<type>/<issue>-<description>`.
- Conventional Commits ending in `(#issue)`.
- PR body lists the acceptance criteria as a checklist.

## 3. Run the checks

Run `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test` (and `npm run db:check` if db files changed) on the checked-out branch, or read `gh pr checks` for a PR you haven't checked out. Report actual results.

## 4. Report

Start with **Strengths**: what's done well, with specific file references. Accurate praise helps the author trust the rest of the review.

Then group findings by their real severity (not everything is blocking):

- **🔴 Blocking**: bugs, security or privacy violations, broken architecture rules, unmet acceptance criteria, failing checks
- **🟡 Should fix**: convention breaks, missing tests or edge cases
- **🟢 Nit**: optional polish

Each finding gets `file:line`, what's wrong, why it matters (cite the CLAUDE.md rule or PRD section), and a concrete fix. Only report problems you verified in the code; say when you're unsure. Never say "looks good" about code you didn't read. Don't comment on code you didn't open.

**Set aside**: list each behavior you considered but judged out of scope for this change, one line each with the reason, so nothing is dropped without anyone knowing. Write "none" if there are none.

End with the acceptance-criteria table and a verdict, **Ready to merge: Yes / With fixes / No**, plus a 1–2 sentence reason. You never merge, even if asked to here: that's for a team member.

---
Review rules adapted from [obra/superpowers](https://github.com/obra/superpowers) (MIT): `requesting-code-review/code-reviewer.md`.
