---
name: add-feature
description: Build a new Unfade feature from a GitHub issue or PRD user story using the Explore → Plan → Implement → Commit workflow with strict TDD. Use when the user asks to add, build, or implement a feature (e.g. "/add-feature 12", "implement the comparison slider").
argument-hint: <issue-number | short feature description>
---

# Add feature: $ARGUMENTS

Follow CLAUDE.md throughout. The git history must show each phase and red → green → refactor.

## Phase 1: Explore (read only, no code yet)

- If `$ARGUMENTS` is an issue number: `gh issue view $ARGUMENTS --comments`. Otherwise find the matching user story in `docs/PRD.md` §6–7 and ask whether there is an issue number to use (commits and branches need one).
- Collect the **acceptance criteria** word for word from the issue and PRD §7.
- Check scope: if it touches a PRD §4 non-goal (manual editing, own models, batch/video, payments, public galleries, social login), stop and say so.
- Read the code it will touch and what can be reused (`src/lib/domain`, `src/lib/validation`, `src/lib/db`, `src/lib/restoration`). Check existing `docs/plans/` for related decisions.
- Check library APIs against installed versions in `node_modules`, not memory.
- List anything that needs a new dependency, external service, or paid API: those need the user's approval.

## Phase 2: Plan

Write `docs/plans/<issue>-<short-name>.md` using the same shape as `docs/plans/5-database.md`:

- **Context**: why this issue, the numbered acceptance criteria, explore findings
- **Approach**: design decisions and trade-offs, which layer each piece lives in (UI → route handler/server action → `src/lib/*`; rules only in `src/lib/domain`)
- **Files**: new and modified, with one line each. Each file has one clear job. Files that change together live together.
- **Interfaces**: the exact function names, signatures, and Zod schemas that tasks produce and consume, so later steps don't make up their own names
- **Review focus**: the 3–5 inputs or failure modes the PRD implies but doesn't spell out, most likely first. Examples: a 0-byte or exactly-10 MB file, a provider timeout partway through polling, the same photo restored twice at once, an expired visitor cookie, another user's id in the URL. A reasonable user's expectation counts as a requirement even when the PRD is silent. Give each one a test in the task that owns the code.
- **Commit sequence**: 🔴 test / 🟢 feat / 🔵 refactor steps, each Conventional Commit ending in `(#<issue>)`. A task is the smallest unit with its own test cycle that a reviewer could reject separately from its neighbors. Fold setup and config into the task that needs them.
- **Spec**: link the issue and the PRD sections the plan follows from

Show the plan to the user and **wait for approval** before implementing. If an architecture decision in CLAUDE.md would change, call that out: CLAUDE.md must be updated in the same PR.

## Phase 3: Implement

- Clean tree required. Branch off up-to-date `main`: `git checkout -b feat/<issue>-<short-kebab-description>`.
- First commit: `docs(<scope>): add plan for <feature> (#<issue>)`.
- For each behavior in the plan:
  1. 🔴 Write the failing test; run it and confirm it fails for the right reason; commit `test(...)`.
  2. 🟢 Minimal code to pass; run the full definition-of-done checks; commit `feat(...)`.
  3. 🔵 Refactor if worthwhile, checks still green; commit `refactor(...)`.
- Project rules to keep in mind while implementing:
  - Zod at every boundary, shared schemas in `src/lib/validation`
  - `import "server-only"` for anything that reads secrets
  - thin route handlers that return `{ error: { code, message } }` on failure
  - progress, error, and retry states for restoration UI
  - mobile-first at 375px with light and dark theme tokens
  - no `any`, no `console.log`, and nothing logged about images, file names, or emails
  - Schema changes only via `npm run db:generate`.
- If the plan turns out wrong mid-way, stop, update the plan file, and tell the user.

## Phase 4: Verify and hand off

```bash
npm run lint && npm run format:check && npm run typecheck && npm test
npm run db:check   # if db code or migrations changed
```

**Evidence before claims:** run each command in this turn and read its output and exit code before saying it passes. "Tests pass" is not the same as "requirements met": re-read the plan and check each acceptance criterion and each review-focus item one by one.

Before handing off, consider running `/review` on the branch for a second look.

Report: what was built, every acceptance criterion with ✅ or ❌ and evidence, the commit list (`git log --oneline main..`), and anything left for the user (e.g. env vars, provisioning). Ask before pushing or opening a PR. The PR body lists the acceptance criteria as a checklist and links the plan file.

---
Planning and verification rules adapted from [obra/superpowers](https://github.com/obra/superpowers) (MIT): `writing-plans`, `test-driven-development`, `verification-before-completion`.
