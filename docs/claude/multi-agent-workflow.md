# Multi-agent workflow: Writer/Reviewer, security, and SAST

Imported by `CLAUDE.md`. How Unfade changes move from an issue to a merge-ready pull request with Claude Code subagents: the delegation rules ("Agent delegation"), then the procedure, the reasons, and the evidence each step leaves on the PR.

## Sources

- **C.L.E.A.R.**: CS 6983 Week 11 lecture, "The C.L.E.A.R. Framework" and "C.L.E.A.R. in Practice" (<https://johnguerra.co/lectures/aiCoding_fall2026/11_Claude_Code_Extensibility/>): **C**ontext, **L**ogic, **E**vidence, **A**rchitecture, **R**isk. The definition and the course's "AI-specific risk" for each letter are copied into `.claude/agents/code-reviewer.md`.
- **Writer/Reviewer pattern**: Week 11 ("WRITE → REVIEW with C.L.E.A.R. → REVISE → HUMAN REVIEW. Never skip Step 4.") and Week 12, "Subagents and Agent Teams" (<https://johnguerra.co/lectures/aiCoding_fall2026/12_Agent_Architectures/index.html>): the Writer generates code with full tools; the Reviewer checks quality, security, and tests; loop until approved (evaluator-optimizer).
- **AI disclosure fields**: Week 11, "PR Metadata for AI Code" (% AI-generated, AI tool, human review, security check), extended in `.github/pull_request_template.md` with the estimation method, the agent identities, SAST, and test results.
- **Agent definitions**: adapted from [VoltAgent/awesome-claude-code-subagents](https://github.com/VoltAgent/awesome-claude-code-subagents) at commit `d58092e` (MIT). Each file names its source at the bottom.
- **Subagent format**: Claude Code sub-agents documentation (<https://code.claude.com/docs/en/sub-agents>). Only `name` and `description` are required; `tools` takes bare tool names, so per-command Bash limits are enforced with frontmatter `PreToolUse` hooks.

## Agent delegation

Subagents live in `.claude/agents/`.

**Roles.** The main session orchestrates: it picks agents, relays findings, and does outward-facing steps (push, `gh pr create`) only with the user's OK. **Writers** (`backend-developer`, `frontend-developer`, `debugger`, `test-automator`, `performance-engineer`) change code and commit locally. **Reviewers** (`code-reviewer`, `security-auditor`, `architect-reviewer`, `penetration-tester`) are read-only and post findings as PR comments. `ui-designer` is a read-only advisor whose spec goes to the Writer.

**Which agents, by task.** One Writer per task. Add an optional agent only when its trigger applies.

| Task                                                                   | Writer (mandatory)                                                                            | Mandatory reviewers                                                                                    | Optional, only when triggered                                       |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| API route, server action, `src/lib`, provider, cron, `local-restorer/` | `backend-developer`                                                                           | `code-reviewer`; `security-auditor` if it touches a security area below                                | `architect-reviewer` (architecture trigger)                         |
| UI: page, component, client hook, styling, UI e2e                      | `frontend-developer`                                                                          | `code-reviewer`; `security-auditor` if it touches a security area below                                | `ui-designer` before a new screen, interaction pattern, or redesign |
| Full-stack feature                                                     | `backend-developer` for the API first, then `frontend-developer` (one at a time, same branch) | `code-reviewer`; `security-auditor` if it touches a security area below                                | `ui-designer`, `architect-reviewer`                                 |
| Bug with unknown cause, failing CI                                     | `debugger`                                                                                    | `code-reviewer`; `security-auditor` if the bug is in a security area                                   |                                                                     |
| Schema or migration change                                             | `backend-developer`                                                                           | `code-reviewer`, `architect-reviewer`, `security-auditor` if ownership or personal data columns change | `performance-engineer` for index or query-plan work                 |
| Tests only                                                             | `test-automator`                                                                              | `code-reviewer`                                                                                        |                                                                     |
| Measured performance task                                              | `performance-engineer`                                                                        | `code-reviewer`                                                                                        | `architect-reviewer` if a cache, queue, or service is proposed      |
| New dependency or external service (after the user approves it)        | the task's Writer                                                                             | `code-reviewer`, `security-auditor`, `architect-reviewer`                                              |                                                                     |
| Security fix                                                           | the Writer for that layer                                                                     | `code-reviewer`, `security-auditor`                                                                    | `penetration-tester` (below)                                        |
| Docs only, no code                                                     | none (main session)                                                                           | none                                                                                                   | `code-reviewer` on request                                          |

- **Security areas** (`security-auditor` is mandatory): authentication, sessions and cookies, authorization and ownership queries, input validation or Zod schemas at a boundary, API routes, uploads and Blob storage, secrets and env, rate limits, cron or test-only routes, the provider adapter, dependencies, `.github/workflows`.
- **Architecture trigger** (`architect-reviewer`): a change to an architecture decision (`docs/claude/architecture.md`), the provider interface, the upload, storage, or ownership design, `src/lib` layering, or a new runtime dependency or service.
- **`penetration-tester`**: only when `security-auditor` recommends it for a HIGH or MEDIUM finding **and** the user authorizes it in the session. Only against the orchestrator's offline local server (PGlite, fake store, fake provider). Never against a deployment, preview, tunnel, provider, or third party.

**Rules.**

- The Reviewer runs in its own context on the pushed PR, reads the diff with `gh pr diff`, and posts a C.L.E.A.R. review (Context, Logic, Evidence, Architecture, Risk; course Week 11 definition) as a PR comment, round by round. **This runs automatically**: `.github/workflows/claude-review.yml` runs `code-reviewer` on every non-draft PR open, push, or ready-for-review, with read-only tools, and a separate job posts the comment and a Writer/Reviewer evidence record (`docs/claude/ci-code-review.md`). Delegate to `code-reviewer` locally only when CI can't run it (for example, no secret is configured), and don't do both for the same commit.
- Reviewers never modify code, commit, approve, or merge. All remediation goes back to a Writer with the exact finding ids (`CR-n`, `SEC-n`, `AR-n`, `PT-n`), and then the Reviewer re-reviews the new SHA. Stop and ask the user if a finding survives two rounds.
- Writers never push, post to GitHub, add dependencies, or edit `.claude/`, `.github/`, or `.semgrep/`. Hooks enforce this.
- Don't double up: no second reviewer for the same concern, and no agent for a trivial change the main session can make directly (docs, a one-line config fix). Don't run read-only reviewers before the PR exists, except `architect-reviewer` on a plan.
- Dependency scanning (`npm audit`) and Semgrep SAST run on every PR, and Dependabot opens upgrade PRs; their gates and rules are in "Dependency scanning: npm audit" and "SAST: Semgrep Community Edition" below.
- The PR template's AI disclosure is filled from evidence: the AI share from `.github/scripts/ai-contribution.sh` with its method, the tool and models, the Writer and Reviewer identities, links to the audit and SAST comments, and real test results. Never fabricate a result, a percentage, or a human approval. "Human review" stays "Pending" until a team member reviews.
- A human team member reviews every PR before merge (C.L.E.A.R. step 4).

## Agent tools and models

| Agent                  | Role                                                        | Tools                               | Bash profile | Model  | Posts to the PR                                 |
| ---------------------- | ----------------------------------------------------------- | ----------------------------------- | ------------ | ------ | ----------------------------------------------- |
| `backend-developer`    | Writer: server, `src/lib`, db, providers, `local-restorer/` | Read, Write, Edit, Bash, Glob, Grep | `writer`     | sonnet | No                                              |
| `frontend-developer`   | Writer: pages, components, client hooks, UI e2e             | Read, Write, Edit, Bash, Glob, Grep | `writer`     | sonnet | No                                              |
| `debugger`             | Writer: defects with unknown cause                          | Read, Write, Edit, Bash, Glob, Grep | `writer`     | sonnet | No                                              |
| `test-automator`       | Writer: test-only tasks                                     | Read, Write, Edit, Bash, Glob, Grep | `writer`     | sonnet | No                                              |
| `performance-engineer` | Writer: measured performance tasks                          | Read, Write, Edit, Bash, Glob, Grep | `writer`     | sonnet | No                                              |
| `code-reviewer`        | Reviewer: C.L.E.A.R. on the PR diff                         | Read, Grep, Glob, Bash              | `reviewer`   | opus   | Yes: review comment (+ inline `COMMENT` review) |
| `security-auditor`     | Reviewer: security, OWASP, Semgrep triage                   | Read, Grep, Glob, Bash              | `reviewer`   | opus   | Yes: audit comment                              |
| `architect-reviewer`   | Reviewer: architecture decisions, deps, schema              | Read, Grep, Glob, Bash              | `reviewer`   | opus   | Yes: architecture comment                       |
| `penetration-tester`   | Reviewer: authorized local dynamic tests                    | Read, Grep, Glob, Bash              | `pentest`    | opus   | Yes: test results comment                       |
| `ui-designer`          | Advisor: design spec before UI work                         | Read, Grep, Glob, Bash              | `designer`   | sonnet | No (spec goes to the Writer)                    |

No agent has `Agent`, `WebFetch`, or `WebSearch`: agents can't spawn agents or pull in untrusted web content, and only the main session orchestrates. Writers use Sonnet and Reviewers Opus, so the Reviewer is a different model and a separate context from the Writer.

## Enforcement (least privilege)

Agent prompts state the rules; hooks enforce them, so a confused or prompt-injected agent can't cross them.

| Control                                                   | Where                               | Effect                                                                                                                                                                                                                                                                                                                                                                                    |
| --------------------------------------------------------- | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No Edit/Write/NotebookEdit for reviewers and the designer | `disallowedTools` in each agent     | Reviewers can't change files with tools                                                                                                                                                                                                                                                                                                                                                   |
| `agent-bash-guard.sh reviewer` / `pentest` / `designer`   | `.claude/hooks/`, agent frontmatter | Allowlist only: read-only git and `gh`, `gh api` GETs, project checks (`npm test`, lint, typecheck, `db:check`, vitest), Semgrep without autofix or output, the two read-only repo scripts, inspection commands. One plain command per call (no `;`, `&&`, pipes, `$( )`, redirection). PR comments only as a quoted `AGENT_COMMENT_EOF` heredoc; reviews only with `"event": "COMMENT"`. |
| `pentest` profile                                         | same                                | Adds `curl` with every URL on `localhost`, `127.0.0.1`, or `[::1]`; no curl file reads or writes                                                                                                                                                                                                                                                                                          |
| `agent-bash-guard.sh writer`                              | same                                | Writers build, test, and commit, but can't push, create or comment on PRs and issues, write through `gh api`, install dependencies, skip commit hooks, switch to `main`, migrate, deploy, or touch `.env*`                                                                                                                                                                                |
| `agent-edit-guard.sh`                                     | Writer frontmatter                  | Writers can't edit `.claude/`, `.github/`, `.semgrep/`, `.semgrepignore`: the agents, hooks, CI, PR template, and SAST rules that check them                                                                                                                                                                                                                                              |
| Every profile                                             | same                                | Never `git push`, `gh pr merge/close/edit/ready`, `--approve`, `git reset --hard`, `git clean`, `rm -rf`, Vercel, `db:migrate`, `drizzle-kit push`, `.env*`                                                                                                                                                                                                                               |
| `settings.json` permissions and `protect-files.sh`        | existing                            | Still apply to every agent on top of the hooks (for example, `gh pr comment` isn't pre-approved, so the user sees and approves each post)                                                                                                                                                                                                                                                 |

Tests: `bash .claude/hooks/tests/agent-bash-guard.test.sh` and `bash .claude/hooks/tests/agent-edit-guard.test.sh`.

Frontmatter hooks of project agents run only after the workspace trust dialog has been accepted for this folder. A headless `claude -p` session doesn't count as accepting it, so run the workflow in an interactive, trusted session.

## The loop for one pull request

The main session is the **orchestrator**. It delegates, relays findings, and does the outward-facing steps (push, open the PR) only after the user approves them.

1. **Plan.** Read the issue. Pick the Writer from the matrix in "Agent delegation". For a new screen, ask `ui-designer` for a spec first; for an architecture change, ask `architect-reviewer` to review the plan first.
2. **Write.** Create the branch `<type>/<issue>-<description>` off `main`. Delegate to the Writer with the issue number, the acceptance criteria, and any spec. The Writer works test-first, runs the definition of done, commits locally, and returns a handoff.
3. **Open the PR.** With the user's OK: `git push -u origin <branch>`, then `gh pr create --base main` with `.github/pull_request_template.md` filled from evidence. Request review from the human teammate. Fields not known yet say "Pending".
4. **Automated checks run on the PR**: CI (lint, format, typecheck, db:check, coverage, e2e) and Semgrep SAST, which posts the "Semgrep CE (SAST) results" comment and uploads SARIF.
5. **Review, round 1.** `.github/workflows/claude-review.yml` runs `code-reviewer` automatically when the PR is opened or marked ready, and posts the C.L.E.A.R. comment with a Writer/Reviewer record (`docs/claude/ci-code-review.md`). Only if CI can't run it (no secret), delegate to `code-reviewer` locally with the PR number and `round 1`, in a fresh subagent context. If the matrix says so, delegate to `security-auditor` too (both are read-only, so they can run in parallel). Each posts its comment on the PR and returns the finding list.
6. **Revise.** If there are blocking findings (`issue (blocking)`, `HIGH`, or `MEDIUM` not accepted by the team), pass the exact `CR-n` / `SEC-n` / `AR-n` list to the same Writer type. The Writer fixes and commits; the orchestrator pushes with the user's OK. Reviewers never patch code.
7. **Review, round 2+.** Pushing the Writer's fixes starts the next round in CI (or delegate again locally with `round 2`). The Reviewer checks each earlier finding against the new SHA and posts a follow-up table. Repeat until no blocking findings remain. If the same finding survives two rounds, stop and ask the user.
8. **Penetration test (optional).** Only if the security-auditor recommends it **and** the user authorizes it in the session. The orchestrator starts an offline server (see below), then delegates to `penetration-tester` stating the authorization.
9. **Disclosure.** Run `.github/scripts/ai-contribution.sh origin/main HEAD`, and update the PR's AI disclosure with real values and links to the agent comments and checks. For course evidence, run `.github/scripts/review-evidence.py --repo weiyiships/unfade <pr>`; it reads the rounds, fix commits, and human reviews from GitHub.
10. **Human review.** A team member reviews with C.L.E.A.R. and approves or requests changes. Agents never approve, merge, or write "approved" for a human. "Human review" stays "Pending" until a human acts.

### Delegation prompts

```text
Use the backend-developer agent. Issue #<n> on branch <branch>. Acceptance criteria: <list>. Work test-first, run the definition of done, commit, and hand back.
Use the code-reviewer agent on PR #<n>, round <r>. Review the PR diff with C.L.E.A.R. and post your review on the PR.
Use the security-auditor agent on PR #<n>, round <r>. Audit the diff, triage the Semgrep results, and post your audit on the PR.
Use the backend-developer agent on branch <branch> to fix these findings from PR #<n>: CR-2, CR-4, SEC-1 (<required change for each>). Fix exactly these, run the definition of done, commit, and hand back.
The user authorized a local penetration test of PR #<n> in this session. Use the penetration-tester agent against http://localhost:3200 (offline test mode) to confirm SEC-1.
```

### Offline server for penetration tests

Same env as the e2e servers in `playwright.config.ts`, on a port nobody else uses, started by the orchestrator in the background:

```bash
DATABASE_DRIVER=pglite RESTORATION_PROVIDER=fake IMAGE_STORE=fake \
SESSION_SECRET=pentest-only-session-secret-not-used-anywhere \
BLOB_READ_WRITE_TOKEN=vercel_blob_rw_pentest_not-a-real-token \
NEXT_PUBLIC_VERCEL_BLOB_API_URL=http://localhost:3200/api/test/blob \
npm run dev -- --port 3200
```

Stop it when the test is done. Nothing in it reaches real storage, a real provider, or a real database.

## Dependency scanning: npm audit

The `dependency-audit` job in `.github/workflows/ci.yml` runs on every pull request and on `main`. It installs from the lockfile (`npm ci --ignore-scripts`) and runs three gates:

| Gate                                       | Command                                       | Why                                                                                                                                                                                                                                  |
| ------------------------------------------ | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Production dependencies, moderate or worse | `npm audit --omit=dev --audit-level=moderate` | They ship to users                                                                                                                                                                                                                   |
| Any dependency, high or worse              | `npm audit --audit-level=high`                | Dev tools run in CI and on developers' machines                                                                                                                                                                                      |
| Registry signatures and attestations       | `npm audit signatures`                        | Tampered packages. An invalid signature fails; a registry key the npm client can't fetch (`EMISSINGSIGNATUREKEY`, seen intermittently on an unchanged lockfile) is retried 3 times, then reported as ⚠️ unverifiable without failing |

All advisories, including the ones below the gates, go to the job summary, to an `npm audit` PR comment that is updated in place, and to a 30-day artifact. The job never runs `npm audit fix`; upgrades are dependency PRs the team approves (CLAUDE.md Do's), reviewed by `security-auditor`. Check the suggested fix version: npm can propose a major _downgrade_. For example, on 2026-12-14 it proposed `drizzle-kit@0.18.1` for the moderate `esbuild` advisory in dev dependencies.

**Dependabot** (`.github/dependabot.yml`) opens the upgrade PRs:

- npm weekly, with dev minor and patch updates grouped
- GitHub Actions weekly, which keeps the SHA pins current
- `local-restorer/` pip monthly, ignoring the deliberately pinned `torch`, `torchvision`, `basicsr`, and `numpy`

Each Dependabot PR runs the same CI, dependency audit, and Semgrep, and needs a human review. Security updates, as opposed to version updates, also need "Dependabot security updates" turned on in the repo settings (an admin task). The AI review skips Dependabot PRs unless the API key is also added as a _Dependabot_ secret, because Dependabot PRs don't receive Actions secrets.

## SAST: Semgrep Community Edition

- **Local**: `brew install semgrep` (or `python -m pip install semgrep==1.189.0`), then `.github/scripts/semgrep-scan.sh --baseline origin/main`. Rule tests: `semgrep --test --metrics=off .semgrep/rules`.
- **CI**: `.github/workflows/semgrep.yml` runs on every pull request and on `main`. It pins Semgrep 1.189.0 and pins actions by commit SHA. It tests the project rules, then runs two passes:
  - all tracked files: `.semgrep/rules/unfade.yml`, `p/secrets`, `p/github-actions`, `p/dockerfile`
  - application code without tests and e2e: `p/owasp-top-ten`, `p/typescript`, `p/react`, `p/nextjs`, `p/nodejsscan`, `p/jwt`, `p/python`

  Each pass runs once on the whole repo and once diff-aware against the PR base (`--baseline-commit`). **Only new ERROR-severity findings fail the check.** Existing findings are reported for triage. `security-auditor` triages new findings. Results go to one PR comment that is updated in place, the job summary, the Security tab (SARIF), and a 30-day artifact. Comments show rule, severity, location, and message only, never the matched text, so a detected secret isn't repeated.

- **Project rules** (`.semgrep/rules/unfade.yml`, tested by `unfade.fixture.ts`): edge runtime, `sql.raw` with values, server env in `"use client"` modules, console logging, `decodeJwt`, `jwtVerify` without an audience, and provider SDKs outside the adapter. Each maps to a rule in CLAUDE.md or `docs/claude/architecture.md`.
- **Ignored paths**: `.semgrepignore` (dependencies, build output, generated files, the restorer's venv and weights, rule fixtures, agent worktrees).
- **Suppressing a finding**: only for a triaged false positive, with `// nosemgrep: <rule-id> -- <reason>` on the line, added by a Writer and accepted by the security-auditor. Never add a path to `.semgrepignore` to hide a finding.

## What a finished PR shows

- The filled PR template: AI share and how it was estimated, tool and models, Writer and Reviewer identities, links to the audit and SAST comments, real test results, and human review status
- `🤖 C.L.E.A.R. review — round N` comments from `code-reviewer`, with a follow-up table after each fix round
- `🔒 Security audit` comments when the matrix requires them
- The `Semgrep CE (SAST) results` comment and a green or red "Semgrep SAST" check
- Writer fix commits that cite the finding ids
- A human review
