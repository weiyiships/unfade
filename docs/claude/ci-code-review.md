# Automatic C.L.E.A.R. review in GitHub Actions

`.github/workflows/claude-review.yml` runs the repo's `code-reviewer` agent (`.claude/agents/code-reviewer.md`) on every pull request and posts a C.L.E.A.R. review comment. It is the **Reviewer** step of the Writer/Reviewer loop in `docs/claude/multi-agent-workflow.md` "Agent delegation". The workflow and the agent rules are described in `docs/claude/multi-agent-workflow.md`.

## What happens on a PR

| Event                                                          | Result                                                                                                                                                                                |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PR opened, reopened, or a new commit pushed (`synchronize`)    | Review round N+1 is posted                                                                                                                                                            |
| Draft PR marked **Ready for review**                           | Review round is posted (drafts are skipped until then)                                                                                                                                |
| PR from a fork                                                 | Skipped: secrets never reach fork code                                                                                                                                                |
| Dependabot PR                                                  | Skipped with a warning, unless the API key is also added as a Dependabot secret (Settings → Secrets and variables → Dependabot), because Dependabot PRs don't receive Actions secrets |
| Actions → Claude PR review → **Run workflow** with a PR number | Review round on that PR (for re-runs and verification)                                                                                                                                |

Two jobs, so the AI never holds a token that can write:

1. **`review`**
   - Checks out the PR head.
   - Restores `.claude/`, `.github/claude-review/`, `CLAUDE.md`, `docs/PRD.md`, and `docs/claude/` (the guidance CLAUDE.md imports) from the **base** commit, so a PR can't quietly rewrite its own reviewer. If it changes them, a notice says so, and the change is reviewed as code.
   - Deletes the project `settings.json` from the throwaway checkout, because its allow list pre-approves `git commit` and npm scripts.
   - Runs `claude -p --agent code-reviewer` with the prompt in `.github/claude-review/prompt.md`.
   - Claude returns JSON that must match `.github/claude-review/review-schema.json`: a verdict, findings for every C.L.E.A.R. letter, acceptance criteria, checks, follow-up on earlier rounds, and notes on the AI disclosure.
2. **`publish`**
   - Never runs Claude and never runs PR code. It checks out `.github/scripts` from the base commit.
   - `claude-review-render.py` turns the JSON into the comment. It derives the verdict from the blocking findings (whatever the model claimed) and neutralizes HTML comment markers and @mentions in model text.
   - It appends the **Writer/Reviewer record** and posts one new comment per round with `gh pr comment`.

The comment starts with `<!-- agent-review:code-reviewer round=N sha=<head> -->`, the same marker a locally delegated `code-reviewer` uses, so rounds from CI and local sessions number together.

## Required secrets and settings (repo admin)

Only an admin can add these (Settings → Secrets and variables → Actions). A collaborator with write access can't.

| Name                      | Kind     | Required         | Purpose                                                                                        |
| ------------------------- | -------- | ---------------- | ---------------------------------------------------------------------------------------------- |
| `ANTHROPIC_API_KEY`       | Secret   | One of these two | Claude API key (Console, usage-billed). Takes precedence if both are set.                      |
| `CLAUDE_CODE_OAUTH_TOKEN` | Secret   | One of these two | Long-lived token from `claude setup-token`, using a Pro, Max, Team, or Enterprise subscription |
| `CLAUDE_REVIEW_MAX_USD`   | Variable | No (default `5`) | Spend cap per review run (`--max-budget-usd`; an estimate, and a run can slightly exceed it)   |

No GitHub App is needed: the workflow uses the built-in `GITHUB_TOKEN`. (PR #44's first version used `anthropics/claude-code-action`, which failed with "Claude Code is not installed on this repository" because the Claude GitHub App wasn't installed.) If neither secret is set, the `review` job warns, skips, and passes, and nothing is posted.

Cost reference: a local dry run of this exact command on PR #44 took 15 turns and cost $0.65 (Opus 5.5). Larger diffs cost more.

## Permissions (least privilege)

| Where                      | Granted                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Why                                                                                                                                                           |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workflow default           | `contents: read`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Nothing else unless a job asks                                                                                                                                |
| `review` job token         | `contents`, `pull-requests`, `issues`, `checks`, `statuses`, `actions`: all **read**                                                                                                                                                                                                                                                                                                                                                                                                                                           | `gh pr view/diff/checks`, `gh issue view`, and reading earlier comments. The token can't comment, approve, or push.                                           |
| `review` job: Claude tools | Agent frontmatter: `Read, Grep, Glob, Bash, StructuredOutput`; `disallowedTools` includes Edit, Write, NotebookEdit, Agent, and web tools                                                                                                                                                                                                                                                                                                                                                                                      | Read-only agent                                                                                                                                               |
| `review` job: CLI flags    | `--permission-mode dontAsk` (anything not allowed is denied); `--allowedTools`: Read, Grep, Glob, StructuredOutput, `gh pr view/diff/checks`, `gh issue view`, `gh api` on this PR's comment lists, `git log/show/diff/rev-parse/ls-files`; `--disallowedTools`: Edit, Write, NotebookEdit, Agent, WebFetch, WebSearch, `gh pr comment/review/merge/close/edit`, `git push/commit/add/checkout/switch/restore/reset/stash`, npm, npx, curl, wget; `--strict-mcp-config` (no MCP servers); `--max-turns 40`; `--max-budget-usd` | Deny rules win over allow rules. A chained command such as `gh pr diff 1 && rm x` doesn't match an allow rule, so it is denied.                               |
| `review` job: hooks        | `agent-bash-guard.sh reviewer` from the agent frontmatter                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Frontmatter hooks may not run in a headless, untrusted workspace. The flags above are the enforced boundary in CI; the hook adds defense in depth if it runs. |
| `publish` job token        | `contents: read`, `pull-requests: write`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Posts the comment. No Claude, no API key, no PR code.                                                                                                         |
| Never                      | approve, request changes, merge, close, push, edit files                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Not reachable by either job. The tests below pin this.                                                                                                        |

Actions are pinned to commit SHAs and the CLI to `CLAUDE_CODE_VERSION`. Updating either is a reviewed change.

**Trust boundary.** `pull_request` workflows from branches in this repo run the PR's own version of the workflow file. Anyone who can push a branch can therefore change the workflow in that branch. Restoring the review rules from the base stops a PR from changing its own _rules_ by accident or through prompt injection in the diff, but repo write access stays the real boundary. Fork PRs are excluded.

## Course evidence: Writer and Reviewer identities and the AI disclosure

Each review comment ends with a **Writer/Reviewer record**:

- **Writer:** as declared in the PR body's AI disclosure ("Writer agent" row). It is recorded as declared and not verified; the reviewer's `disclosure_notes` flag claims that the diff or checks contradict.
- **Reviewer:** the `code-reviewer` agent, its definition at the base commit, the models it actually used (from the CLI's `modelUsage`), and the Claude Code version.
- The declared **% AI-generated**, **AI tool and model**, and **Human review**.
- Run link, turns, and cost.

The same record is embedded as `<!-- review-evidence {...} -->` in the comment. It is also saved as the `claude-review-evidence` artifact (90 days) and printed in the job summary.

To build the evidence for the assignment's two Writer/Reviewer PRs from GitHub data:

```bash
python3 -I .github/scripts/review-evidence.py --repo weiyiships/unfade <pr> <pr>
python3 -I .github/scripts/review-evidence.py --repo weiyiships/unfade --search   # every PR with a code-reviewer round
```

For each PR it lists the review rounds (CI or local), the verdicts and finding counts, the Writer's fix commits between rounds, other agent comments (security-auditor), and real human GitHub reviews. It marks the loop **complete** only when all of these hold:

- a Writer is declared in the PR body
- at least one round was posted
- every round that requested changes was followed by Writer commits and a later round
- a person reviewed the PR on GitHub

It never fills a gap; it says what is missing.

### Making a PR count

1. Fill the PR template's AI disclosure, including **Writer agent** (for example `backend-developer (sonnet)`) and **Reviewer agent** (`code-reviewer (CI, opus)`).
2. Open the PR as ready (or mark a draft ready). Round 1 is posted automatically.
3. Delegate the `CR-n` findings to the same Writer agent. Push its fix commits; round 2 is posted automatically, with a follow-up table on each earlier finding.
4. Repeat until no blocking findings remain, then a teammate reviews on GitHub (approve or request changes).
5. Run `review-evidence.py` and link its output in the course submission.

## Verification

Static checks, run locally and in CI:

- `npx vitest run src/test/claude-review-config.test.ts` pins the triggers, the draft and fork skipping, the read-only review job, the comment-only publish job, the allow and deny lists, the restoring of base-branch rules, the SHA-pinned actions and CLI version, the agent's tools, the schema's five letters, and the renderer's behavior (marker, all letters shown, verdict from blocking findings, declared-disclosure parsing, marker and mention neutralizing). Against PR #44's original workflow, 13 of these 19 tests fail.
- `actionlint .github/workflows/claude-review.yml`

A dry run of the same command, done once while building this and repeatable:

- On PR #44 (head `bc4b25f`), `claude -p --agent code-reviewer ...` with the workflow's exact flags returned valid structured output: 15 turns, $0.65, `claude-opus-5-5`.
- The only permission denial was `git ls-tree`, a read the allow list doesn't include.
- Rendering that output produced the expected comment and evidence record.
- Two findings during the dry run shaped the workflow: `--setting-sources user` hides project agents (`--agent code-reviewer` not found), and an agent whose `tools` list lacks `StructuredOutput` silently returns no structured output.

End to end, once an admin has added a secret:

1. On this PR (#44), push a commit or run the workflow by hand with `pr: 44`. Expect a `review` job and a `publish` job. For this first run only, the publisher logs "Bootstrap": the base branch doesn't have the render script yet.
2. Check the comment: it starts with the round marker, shows all five letters, shows a verdict and the Writer/Reviewer record, and its author is `github-actions[bot]`.
3. Check that the reviewer changed nothing: the run log shows no edits or writes (`permission_denials` in `result.json` in the `claude-review` artifact lists any attempted ones), the branch has no new commits, and the PR has no approval or review state from the bot.
4. Push another commit and confirm round 2 is posted, with a "Follow-up on earlier rounds" table.
5. Remove the secret, or run on a fork PR: the job skips with a warning and nothing is posted.
6. Run `review-evidence.py` on the PR and check that the rounds and the human review appear.
