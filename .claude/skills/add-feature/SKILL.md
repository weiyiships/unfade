---
name: add-feature
description: Build a new Unfade feature from a GitHub issue or PRD user story using the Explore → Plan → Implement → Commit workflow with strict TDD. Use when the user asks to add, build, or implement a feature (e.g. "/add-feature 12", "implement the comparison slider").
argument-hint: <issue-number | short feature description>
allowed-tools: Read, Grep, Glob, Bash(gh issue view:*), Bash(gh issue list:*), Bash(gh pr list:*), Bash(gh pr view:*), Bash(git status:*), Bash(git log:*), Bash(git diff:*), Bash(git show:*), Bash(git branch:*), Bash(git fetch:*), Bash(git ls-tree:*), Bash(git switch:*), Bash(git checkout -b:*), Bash(git pull:*), Bash(grep:*), Bash(ls:*)
---

# Add feature: $ARGUMENTS

## Inputs

- `$ARGUMENTS`: a GitHub issue number (preferred) or a short description. Branches and commits need an issue number, so if you're only given a description, find the matching issue (`gh issue list`) or ask for one.
- CLAUDE.md and `docs/PRD.md` are already in context and take precedence over this skill.

## Instructions

### Phase 1: Explore (read only)

1. `gh issue view <n> --comments`. Copy the **acceptance criteria word for word**, plus the PRD §6–7 requirement they come from.
2. **Scope check**: if any part is a PRD §4 non-goal, say so and stop.
3. **Already done?** Check merged PRs (`gh pr list --state merged --search "#<n>"`) and the code. List each criterion as done, partly done, or not started.
4. **Prerequisites**: list the other issues or infrastructure this needs (routes, auth, Blob, DB tables), and whether each exists yet. If a prerequisite is missing, propose what can be built now without it (usually the `src/lib/domain` and `src/lib/db` layers) and what has to wait.
5. Read the code it will touch and what can be reused (`src/lib/domain`, `src/lib/validation`, `src/lib/db`, `src/lib/restoration`) and any related `docs/plans/`. Check library APIs against `node_modules`, not memory.
6. Flag anything that needs a new dependency, external service, or paid API. Those need the user's approval.

### Phase 2: Plan, then wait for approval

**Branch first, so the plan doesn't land on whatever branch is checked out.** The tree must be clean; if it isn't, show `git status` and stop. Then run each of these as its own command:

1. `git switch main`
2. `git pull`
3. `git checkout -b feat/<n>-<short-kebab-description>`

Then write `docs/plans/<n>-<short-name>.md` in the same shape as `docs/plans/5-database.md`. Leave it uncommitted until it's approved:

- **Context**: why this issue, the numbered acceptance criteria, explore findings (including prerequisites and anything already done)
- **Approach**: design decisions and trade-offs, and which layer each piece lives in
- **Files**: new and modified, with one line each
- **Interfaces**: the exact function names, signatures, and Zod schemas that later steps rely on
- **Review focus**: the 3–5 inputs or failure modes the PRD implies but doesn't spell out, most likely first. Each one gets a test in the task that owns the code.
- **Out of scope**: the criteria or parts deliberately left for later, and why
- **Commit sequence**: 🔴 `test` / 🟢 `feat` / 🔵 `refactor` steps, each a Conventional Commit ending in `(#<n>)`

Show the user a short summary of the plan and **stop until they approve it**. If an architecture decision in CLAUDE.md would change, say so: CLAUDE.md must be updated in the same PR.

### Phase 3: Implement (after approval)

1. Check you're on the `feat/<n>-…` branch from Phase 2. Apply any changes the user asked for in the plan, then commit it first: `docs(<scope>): add plan for <feature> (#<n>)`.
2. If the user rejects the plan, delete the plan file and leave the branch empty for them to delete. Don't delete the branch yourself.
3. For each task in the plan:
   - 🔴 Write the failing test. Run it and show it **fails for the right reason**. Commit `test(...)`.
   - 🟢 Write the minimal code to pass. Run the full checks. Commit `feat(...)`.
   - 🔵 Refactor if worthwhile, with checks still green. Commit `refactor(...)`.
4. If the plan turns out wrong, stop, update the plan file (and commit it), and tell the user before continuing.

### Phase 4: Verify and hand off

```bash
npm run lint && npm run format:check && npm run typecheck && npm test
npm run db:check   # if src/lib/db or drizzle/ changed
npm run build      # if src/app or config changed
```

Then re-read the plan and check each acceptance criterion and each review-focus item one by one. Suggest running `/review` before opening a PR.

## Constraints

**Must**

- Wait for the user to approve the plan before writing any non-plan code.
- Commit each test before the code that makes it pass, so the history shows red → green.
- Follow the CLAUDE.md conventions:
  - Zod at every boundary, with shared schemas in `src/lib/validation`
  - `import "server-only"` for anything that reads secrets
  - thin route handlers that return `{ error: { code, message } }`
  - pure `src/lib/domain`
  - mobile-first at 375px with light and dark tokens
- Generate schema changes with `npm run db:generate`.
- Run every check in this session before claiming it passes.

**Must not**

- Chain commands with `&&`, `;`, or `echo`, or use `2>&1` redirects, loops, or `cat` of several files. Use one plain command per Bash call, and the Read tool for files: chained commands don't match the pre-approved tools and get denied.

- Build PRD §4 non-goals, or features outside this issue's acceptance criteria.
- Add a dependency, external service, or paid API without approval.
- Use `any`, `@ts-ignore`, `!` on external data, `console.log`, or `runtime = "edge"`.
- Log image URLs, file names, emails, or passwords.
- Call a real AI provider, read `.env*`, commit to `main`, push, open a PR without asking, force-push, or merge.
- Skip, delete, or weaken tests.

## Expected behavior

**Stop points**, each ending with a question to the user:

1. After Explore, if the issue is out of scope, already done, or blocked by a missing prerequisite with nothing that can be built now
2. After Plan: always (approval gate)
3. During Implement, if the plan has to change

**After the plan, the message contains:** the plan's path, the acceptance criteria with done / partly / not started, the prerequisites, the review-focus list, and the commit sequence, then "Approve this plan?"

**After implementing, the final message contains:**

1. What was built (2–3 lines)
2. An acceptance-criteria table: criterion | ✅ / ❌ / deferred | evidence (test name or `file:line`)
3. Review-focus items with the test that covers each one
4. Checks: each command with ✅ or ❌ and the test count
5. Commits: the output of `git log --oneline main..`
6. Follow-ups for the user (env vars, provisioning, deferred criteria), then "Run /review, then push and open a PR?"

---

Planning and verification rules adapted from [obra/superpowers](https://github.com/obra/superpowers) (MIT): `writing-plans`, `test-driven-development`, `verification-before-completion`.
