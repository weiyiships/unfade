---
name: report-bugs
description: Turn a list of bugs the user found while checking an Unfade implementation into GitHub issues — check each one isn't already reported, then draft and create Scrum-style bug issues (expected vs. actual, steps to reproduce, acceptance criteria, definition of done, labels, milestone). Use when the user lists bugs to report or file (e.g. "/report-bugs upload accepts GIFs; slider jumps on mobile").
argument-hint: "<bug 1>; <bug 2>; ...  (or a numbered list)"
allowed-tools: Read, Grep, Glob, Bash(gh issue list:*), Bash(gh issue view:*), Bash(gh label list:*), Bash(gh api:*), Bash(gh issue create:*), Bash(git log:*), Bash(git status:*), Bash(git branch:*)
---

# Report bugs: $ARGUMENTS

## Inputs

- `$ARGUMENTS`: one or more bugs, separated by `;`, new lines, or list numbers. Each one is a short note from the user, e.g. "upload accepts GIFs".
- If `$ARGUMENTS` is empty, ask the user for the list and stop.
- CLAUDE.md and `docs/PRD.md` are already in context.

## Instructions

### 1. Split the list

Number the bugs B1, B2, … and restate each in one line.

### 2. Check for duplicates

For each bug, search existing issues with 2–3 keyword searches:

```bash
gh issue list --state open --search "<keywords>" --json number,title,labels
```

Open the best matches with `gh issue view <n>`. Mark each bug as:

- **Duplicate of #N**: an open issue already describes the same problem. Don't create a new one.
- **New**: no match.

### 3. Draft each new issue

Use the repo's existing bug format:

```markdown
**Context:** Found while checking <what was being checked>. Related: #N.

## Bug

<one-sentence summary>

- **Expected:** <what should happen, citing the PRD FR or CLAUDE.md decision>
- **Actual:** <what happens>

## Steps to reproduce

1. ...

## Acceptance criteria

- [ ] <testable outcome>
- [ ] Covered by a regression test

## Definition of done

- [ ] Tests written first and passing
- [ ] `npm run lint && npm run format:check && npm run typecheck && npm test` passes
- [ ] PR reviewed and approved by the other partner
```

- Title: short, describes the wrong behavior (e.g. "Upload accepts GIF files").
- Labels: `bug` plus a priority: `p0` (breaks a P0 story or a security/privacy rule), `p1` (breaks a P1 story or has a workaround), `p2` (cosmetic).
- Milestone: the sprint of the related story (`gh api repos/{owner}/{repo}/milestones`).

### 4. Create

Create each new issue:

```bash
gh issue create --title "<title>" --body "<body>" --label bug --label <priority> --milestone "<milestone>"
```

### 5. Report

Report in the format under **Expected behavior**.

## Constraints

**Must**

- Search for duplicates before drafting any issue.
- Write expected vs. actual for every bug.
- Make every acceptance criterion testable.

**Must not**

- Create an issue for a duplicate.
- Fix the bug or edit code.
- Include personal data (emails, real photo names, image URLs) in an issue.

## Expected behavior

The final message contains:

1. A table: bug, result (Duplicate of #N / Created #N), title, labels, milestone
2. The URL of each created issue
