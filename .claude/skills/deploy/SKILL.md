---
name: deploy
description: Ship the current Unfade branch to a Vercel preview deployment — verify all checks, push, open or update the PR, and report the preview URL. Production deploys and production migrations are never run by this skill.
argument-hint: "[preview]  (production is not supported, see below)"
disable-model-invocation: true
---

# Deploy (preview)

Production is deployed by merging to `main`, and a team member does that merge. This skill **never** runs `vercel --prod`, `vercel deploy --prod`, `npm run db:migrate` against production, `gh pr merge`, or a force-push. If `$ARGUMENTS` asks for production, explain this, suggest they open or merge the PR themselves, and stop.

## 1. Pre-flight

- `git branch --show-current` must not be `main`. If it is, stop.
- `git status`: the tree must be clean. If there's uncommitted work, show it and ask whether to commit it first.
- The branch name matches `<type>/<issue>-<description>`, and the commits are Conventional Commits ending in `(#issue)`. Flag any that aren't.

## 2. Verify (all must pass; show real output)

```bash
npm run lint
npm run format:check
npm run typecheck
npm run db:check
npm test
npm run build
```

If anything fails, stop and report. Don't deploy a red build, and never skip or weaken tests to get green.

Run every check fresh on the exact tree you're about to push, even if they passed earlier in the session: a green run only proves the tree it ran on. Read each exit code. "Lint passed" is not "build passed".

## 3. Migrations and env check

- If `drizzle/` has new migration files in this branch (`git diff --name-only main... -- drizzle/`), list them and say clearly that production migrations need a team member to run them. Don't run them.
- If new env vars were added (in `.env.example` or `parse*Env` Zod schemas), list them and remind the user to set them in Vercel for Preview and Production (`vercel env add`, which the user runs, or the Vercel dashboard). Never read `.env*` files.
- Confirm the build doesn't use a real restoration provider in tests or scripts.

## 4. Push and PR (each needs the user's OK; the settings prompt for it)

- `git push -u origin <branch>`
- If there's no PR yet (`gh pr view` fails), ask, then `gh pr create` with:
  - a Conventional Commit title
  - `Closes #<issue>`
  - the acceptance criteria checklist from the issue
  - a link to the `docs/plans/` file if there is one
  - the verification results
  - any migrations or env vars the reviewer must handle
- If a PR exists, the push updates it.
- **If the push is rejected**, the remote has moved. Fetch and show the user what changed, and let them choose between rebasing and merging `main`. Never force-push.

## 5. Preview URL

- Vercel's Git integration builds a preview for each push. Watch `gh pr checks` until the Vercel check finishes, and get the preview URL from the check or the PR comments.
- If there's no Vercel integration on the repo, offer to run `vercel deploy` (preview only, needs the user's OK).
- Also confirm GitHub Actions CI passes (`gh pr checks`).

## 6. Report

Give the branch, the PR URL, the preview URL, the status of CI and the Vercel check, and the follow-ups for a team member: migrations to run, env vars to set, and the merge to `main` that deploys to production. Only report a check as green if you saw it green. Report pending checks as pending.

---
Verification and branch-finishing rules adapted from [obra/superpowers](https://github.com/obra/superpowers) (MIT): `verification-before-completion`, `finishing-a-development-branch`.
