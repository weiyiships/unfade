---
name: report-bugs
description: Turn a list of bugs the user found while checking an Unfade implementation into GitHub issues. Checks each bug against open and closed issues, open PRs, and follow-ups recorded in docs/, confirms it in the code at the current commit, drafts Scrum-style bug issues (expected vs. actual, reproduction, environment, story link, priority with a reason, acceptance criteria, definition of done), waits for approval, then creates them. Use when the user lists bugs to report or file (e.g. "/report-bugs upload accepts GIFs; slider jumps on mobile").
argument-hint: "<bug 1>; <bug 2>; ...  (or a numbered list)"
allowed-tools: Read, Grep, Glob, Bash(gh issue list:*), Bash(gh issue view:*), Bash(gh pr list:*), Bash(gh pr view:*), Bash(gh label list:*), Bash(gh api repos/weiyiships/unfade/milestones:*), Bash(gh issue create:*), Bash(gh issue comment:*), Bash(git log:*), Bash(git status:*), Bash(git branch:*), Bash(git rev-parse:*), Bash(git show:*), Bash(git diff:*), Bash(git fetch:*), Bash(grep:*)
---

# Report bugs: $ARGUMENTS

## Inputs

- `$ARGUMENTS`: one or more bugs, separated by `;`, new lines, or list numbers. Each one is a short note from the user, e.g. "upload accepts GIFs".
- If `$ARGUMENTS` is empty, ask the user for the list and stop.
- CLAUDE.md and `docs/PRD.md` are already in context. They define expected behavior.

## Instructions

Run **one plain command per Bash call**. No `;`, `&&`, `for` loops, `$(…)`, or `cd`. Those don't match the pre-approved tools and get denied. Use Read, Grep, and Glob for files.

### 1. Split the list

- Number the bugs B1, B2, … and restate each in one line as **expected vs. actual**.
- One bug per issue: if a note describes two problems, split it (B2a, B2b).
- If a note asks for something no story or acceptance criterion requires, it's a feature request, not a bug. Mark it and don't draft a bug for it.
- If you can't tell what's wrong from a note, ask about that bug at the approval gate. Don't guess.

### 2. Record the environment

- `git rev-parse --abbrev-ref HEAD` and `git rev-parse --short HEAD`. Every draft states the branch and commit it was checked on.
- If the branch isn't `main`, run `git fetch origin main`, then, after step 4, `git diff --stat origin/main -- <cited files>` for each bug. If the diff is empty, the draft says "Same on `main`". If it isn't, the draft says the bug exists only on that branch and names the open PR for it, if there is one. An issue that cites unmerged code is confusing for whoever picks it up.

### 3. Look for existing records of each bug

For each bug, run at least 3 searches with different keywords (symptom, file or function name, feature area):

- `gh issue list --state all --search "<keywords>" --json number,title,state,labels,milestone`
- `gh pr list --state open --search "<keywords>" --json number,title,headRefName`
- Grep `docs/` (plans, `docs/claude/skill-runs/` review logs) for the file or function name. Reviews record follow-ups there that may never have become issues.

Open every plausible match with `gh issue view <n>` or `gh pr view <n>` and read its acceptance criteria. Classify each bug as one of:

| Result               | When                                                                                                                                                                        | Action                                                                 |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| **Duplicate of #N**  | An open issue already describes this problem                                                                                                                                | Don't create. Note any open PR that fixes it.                          |
| **Covered by #N**    | An open feature issue that isn't built yet has an acceptance criterion that **names** the fix, so a developer working only from that checklist would make it                | Don't create. Quote the criterion.                                     |
| **Add to #N**        | An open feature issue that isn't built yet is where the fix belongs, but its criteria only **imply** it (it's a prerequisite nobody wrote down), or don't mention it at all | Draft a comment for #N that proposes the missing acceptance criterion. |
| **Regression of #N** | A closed issue fixed or built this, and it's broken again                                                                                                                   | Draft a new issue that links #N.                                       |
| **New**              | Nothing above                                                                                                                                                               | Draft a new issue.                                                     |
| **Not confirmed**    | Step 4 can't find the problem in the code                                                                                                                                   | Ask the user at the gate. Don't draft.                                 |

If you're unsure between Covered and Add, choose **Add**. A prerequisite that nobody wrote down is the kind of gap that gets missed, and the user can still decline the comment at the gate.

Check whether a feature is built with `git log --oneline -5 -- <path>` and by reading the code, not from the issue's open or closed state alone.

### 4. Confirm each bug in the code

- Find where it happens and cite `file:line` at the current commit.
- Write steps to reproduce that a teammate can follow. If the bug is only visible by reading code (a missing column, a wrong default), say "Found by reading the code", give the `file:line`, and give the call or query that would show it. Never invent output you didn't see.
- Don't edit code, write files, or run scripts to reproduce. That's `/fix-issue`'s job.

### 5. Draft

Draft every new issue in this format, which matches the repo's existing issues:

```markdown
**User story:** US-<n> (see `docs/PRD.md` §6). Related: #N.

**Context:** Found while checking <what>, on `<branch>` at `<short sha>`. <PRD FR / CLAUDE.md decision it breaks>.

## Bug

<one-sentence summary>

- **Expected:** <what should happen, citing the FR or decision>
- **Actual:** <what happens, with `file:line`>

## Steps to reproduce

1. ...

## Impact

<who or what it blocks>. **Priority p<n>:** <one-line reason>.

## Acceptance criteria

- [ ] <testable outcome that proves the bug is fixed>
- [ ] Covered by a regression test that fails before the fix

## Definition of done

- [ ] Tests written first and passing
- [ ] `npm run lint && npm run format:check && npm run typecheck && npm test` passes
- [ ] PR reviewed and approved by the other partner
```

- **Title:** the wrong behavior in plain words, under 80 characters, e.g. "Upload accepts GIF files". No "Bug:" prefix; the label says that.
- **Labels:** `bug`, one priority, and `accessibility` if it's an a11y barrier.
  - `p0`: breaks a P0 story's acceptance criterion, a security or privacy rule (PRD §8, CLAUDE.md decisions 7–8), or blocks a P0 issue.
  - `p1`: breaks a P1 story, or a P0 story but with a workaround.
  - `p2`: cosmetic, or it only affects tooling.
- **Milestone:** the milestone of the issue it blocks or belongs to (`gh api repos/weiyiships/unfade/milestones`). If there is none, leave it out and say so.
- An **Add to #N** draft is a short comment: what's missing, the proposed acceptance criterion, and the `file:line` evidence.
- Leave out personal data: emails, real people's names, photo file names, image or Blob URLs.

### 6. Approval gate (stop here)

Show the summary table and every draft in full, then ask: "Create these? Reply `all`, list the IDs to create, or tell me what to change." **Stop and wait.** Don't create anything until the user answers in this conversation.

### 7. Create

Only for the IDs the user approved, one command per call:

```bash
gh issue create --title "<title>" --label bug --label <priority> --milestone "<milestone>" --body-file - <<'EOF'
<body>
EOF
```

For **Add to #N**: `gh issue comment <N> --body-file - <<'EOF' … EOF`.

If a create or comment is denied by a permission rule, don't retry and don't work around it. List the commands that didn't run and ask the user to approve them in an interactive session. Never suggest changing `.claude/settings.json` or `permissions.allow`: the `ask` rule on `gh issue create` is a deliberate team gate.

## Constraints

**Must**

- Search open and closed issues, open PRs, and `docs/` before drafting.
- Confirm every bug in the code, with `file:line`, at a recorded commit.
- Give every draft expected vs. actual, steps to reproduce, a story link, a priority with a reason, and testable acceptance criteria.
- Stop at the approval gate before any `gh issue create` or `gh issue comment`.

**Must not**

- Create or comment on anything the user didn't approve.
- Create an issue for a Duplicate or Covered bug, or bundle two bugs into one issue.
- Fix the bug, edit code, or write files.
- Include personal data in an issue.
- Close, edit, relabel, or reopen existing issues.
- Suggest loosening permission rules to get past a denial.
- Use "should", "probably", or "seems to" about behavior you haven't verified.

## Expected behavior

**Stops early when:** the list is empty (asks for it), or at the approval gate (always).

**At the gate, the message contains, in order:**

1. **Environment:** branch and commit, and whether each cited file matches `main`
2. **Table:** ID, bug (one line), result (New / Regression of #N / Add to #N / Duplicate of #N / Covered by #N / Not confirmed / Feature request), proposed title, labels, milestone
3. **Drafts:** each issue or comment body in full
4. **Question:** "Create these? Reply `all`, list the IDs to create, or tell me what to change."

**After creating, the final message contains:**

1. The table again, with each result updated to `Created #N` or `Commented on #N`, plus the URLs
2. Any command that was denied and still needs to run
