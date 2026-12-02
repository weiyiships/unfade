---
name: deploy
description: Ship the current Unfade branch to a Vercel preview deployment — verify all checks and the build, flag migrations and env vars, push, open or update the PR, and report the preview URL. Never deploys to production.
argument-hint: "[preview]"
disable-model-invocation: true
allowed-tools: Read, Grep, Glob, Bash(git status:*), Bash(git branch:*), Bash(git log:*), Bash(git diff:*), Bash(git fetch:*), Bash(gh pr view:*), Bash(gh pr checks:*), Bash(gh pr list:*), Bash(gh issue view:*), Bash(grep:*), Bash(npm run lint), Bash(npm run format:check), Bash(npm run typecheck), Bash(npm run db:check), Bash(npm test), Bash(npm run build)
---

# Deploy (preview)

## Inputs

- `$ARGUMENTS`: empty or `preview`. Production is deployed by a team member merging into `main`, so if `$ARGUMENTS` mentions `prod` or `production`, explain that and stop.
- The current git branch is what gets deployed.

## Instructions

### 1. Pre-flight

1. `git branch --show-current`: if it's `main`, stop.
2. `git status`: if the tree isn't clean, show the changes, ask whether to commit them, and stop.
3. Check the branch name matches `<type>/<issue>-<description>`, and that `git log --oneline main..` shows Conventional Commits ending in `(#issue)`. List any that don't. This is a warning, not a stop.
4. `git fetch origin && git log --oneline HEAD..origin/main`: if `main` has moved ahead, tell the user and ask whether to update the branch first.

### 2. Verify (run fresh, on this exact tree)

```bash
npm run lint
npm run format:check
npm run typecheck
npm run db:check
npm test
npm run build
```

Run **each command as its own Bash call**: no `for` loops, `;`/`echo` chains, pipes to `tail`, or redirects to `/tmp`. Those don't match the pre-approved tools and get denied. Read each exit code. Any failure means **stop and report it**.

### 3. Migrations and env vars

- `git diff --name-only origin/main... -- drizzle/`: list any new migrations, and say that a team member must run them against production.
- `git diff origin/main... -- .env.example 'src/**/*env*'`: list any new env vars, and remind the user to set them in Vercel for Preview and Production.
- `grep -rn 'runtime *= *"edge"' src`: if there are any matches, it's a blocking error.

### 4. Push and open or update the PR (each step needs the user's OK)

`git push` and `gh pr create` are `ask` rules in `.claude/settings.json`, and a tool pre-approval doesn't override them. So in a session that can't show a permission prompt (headless `claude -p`), they're denied even after the user says yes in chat. If that happens, don't retry or work around it. Give the user the exact commands and the full PR title and body, and continue at step 5 once they say it's done.

1. `git push -u origin <branch>`. If the push is rejected, fetch and show the user what changed on the remote, then ask whether to rebase or merge `main`. Never force-push.
2. `gh pr view`: if there's no PR yet, ask first, then run `gh pr create --base main` with:
   - title: the Conventional Commit for the change
   - body:
     - `Closes #<issue>`
     - the acceptance-criteria checklist
     - a link to the `docs/plans/` file, if one exists
     - the verification results, with the commit SHA
     - any migrations or env vars a reviewer must handle
     - **Known review findings**: any unresolved 🔴/🟡 items from a `/review` of this branch in the conversation. Ask the user whether one was run, and never hide findings from reviewers.
   - the PR attribution line at the end

### 5. Preview URL

1. Run `gh pr checks <pr>` and look for a Vercel check.
   - If there is one, wait for it to finish with `gh pr checks <pr> --watch --interval 30`, rather than `sleep` loops.
   - Take the preview URL from the check's details link or the Vercel bot comment (`gh pr view <pr> --comments`).
2. If there's no Vercel check: the repo isn't linked to Vercel yet (see issue #6). Say so, and offer `vercel deploy` (preview only), which needs the user's OK. Don't run `vercel link` or change project settings.
3. Report the status of the GitHub Actions `CI / check` job as well.

## Constraints

**Must**

- Run every verification step in this session, on the exact tree being pushed.
- Ask before `git push`, `gh pr create`, and `vercel deploy`. The settings also enforce this.
- Report each check as it actually is: ✅ passed, ❌ failed, or ⏳ pending.

**Must not**

- Deploy to production: no `vercel --prod`, `vercel deploy --prod`, or `vercel promote`.
- Run `npm run db:migrate` against any shared database.
- Merge, close, or approve a PR.
- Force-push or `git reset --hard`.
- Read `.env*` files or print secrets.
- Deploy from `main`, from a dirty tree, or with any check failing.
- Skip or weaken tests to get green.

## Expected behavior

**Stops early when:**

- production was asked for
- the current branch is `main`
- the tree is dirty
- a check failed
- the push was rejected
- the user declines a push or PR step

Each stop says why and what to do next.

**On success, the final message is a short table and a list:**

| Item    | Value                                                                        |
| ------- | ---------------------------------------------------------------------------- |
| Branch  | `<branch>`                                                                   |
| Commits | number ahead of `main`                                                       |
| Checks  | lint / format / typecheck / db:check / test (N tests) / build: ✅ or ❌ each |
| PR      | URL (new or existing)                                                        |
| CI      | ✅ / ❌ / ⏳                                                                 |
| Preview | URL, or "no Vercel integration: see #6"                                      |

Then **Team follow-ups**: migrations to run, env vars to set, and "merge to `main` deploys to production".

---

Verification and branch-finishing rules adapted from [obra/superpowers](https://github.com/obra/superpowers) (MIT): `verification-before-completion`, `finishing-a-development-branch`.
