## Summary

<!-- What changed and why. Link the issue: "Closes #N". -->

Closes #

## Acceptance criteria

<!-- Copy the issue's / PRD's acceptance criteria (CLAUDE.md Do's). Tick only what has code and a test. -->

- [ ]

## AI disclosure

<!--
Fill in every field from evidence. Never fabricate a result, a percentage, or an approval.
Write "Not run" or "Pending" when something hasn't happened yet, and update the PR when it does.
Workflow and agent rules: docs/claude/multi-agent-workflow.md ("Agent delegation").
-->

| Field                         | Value                                                                                                                                                                                                                                                                           |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **% AI-generated (estimate)** | <!-- e.g. ~85% -->                                                                                                                                                                                                                                                              |
| **Estimation method**         | <!-- Default: `.github/scripts/ai-contribution.sh origin/main HEAD` (added lines in commits with a `Co-Authored-By: Claude` trailer ÷ all added lines, generated files excluded). Paste its output below and note any adjustment, e.g. a human rewrite inside an AI commit. --> |
| **AI tool and model**         | <!-- e.g. Claude Code 2.1.x; orchestrator Claude Opus 5.5 (`claude-opus-5-5`); agents per .claude/agents frontmatter -->                                                                                                                                                        |
| **Writer agent**              | <!-- one of frontend-developer, backend-developer, debugger, test-automator, performance-engineer; and its model -->                                                                                                                                                            |
| **Reviewer agent**            | <!-- code-reviewer: posted automatically by the "Claude PR review" workflow (CI, separate context, read-only), or delegated locally if CI can't run; link the round comment(s) -->                                                                                              |
| **Security audit**            | <!-- security-auditor: link its PR comment and give the counts (HIGH/MEDIUM/LOW), or "Not required: <reason from the delegation matrix>". penetration-tester: link, or "Not run" -->                                                                                            |
| **SAST (Semgrep CE)**         | <!-- Link the "Semgrep CE (SAST) results" comment: pass/fail, new findings, total findings -->                                                                                                                                                                                  |
| **Automated tests**           | <!-- Commands you ran and their real results, e.g. `npm test`: 312 passed; plus the CI run link -->                                                                                                                                                                             |
| **Human review**              | <!-- "Pending", or "Reviewed by @login on YYYY-MM-DD (C.L.E.A.R. applied)". Only the human reviewer writes the second form. -->                                                                                                                                                 |

<details><summary>AI contribution estimate output</summary>

```text
<!-- paste the output of .github/scripts/ai-contribution.sh -->
```

</details>

## Writer/Reviewer log

<!-- One line per round. The Reviewer never edits code; every fix is the Writer's. -->

| Round | Head SHA | Reviewer findings (blocking / should fix / nit) | Writer fix commits |
| ----- | -------- | ----------------------------------------------- | ------------------ |
| 1     |          |                                                 |                    |

## Checks

<!-- Definition of done (CLAUDE.md). Tick only what you ran on this head commit. -->

- [ ] `npm run lint`
- [ ] `npm run format:check`
- [ ] `npm run typecheck`
- [ ] `npm test` (CI runs `npm run test:coverage`)
- [ ] `npm run db:check` (if the schema or migrations changed)
- [ ] `npm run test:e2e` (if a user flow changed)
- [ ] Semgrep: no new ERROR findings
- [ ] Dependency audit (`npm audit`) gates pass
- [ ] No unresolved blocking security findings: every HIGH or MEDIUM `SEC-n` is fixed and re-audited, or the team accepted the risk in this PR
- [ ] Security checklist below: every item ticked or marked N/A with a reason

## Security checklist

<!-- Week 11 "Security check" field, expanded for Unfade. Mark N/A with a reason. -->

- [ ] Inputs validated with Zod at the boundary; no raw SQL with interpolated values
- [ ] Ownership checked in the query; misses return the same 404
- [ ] Secrets only in `server-only` modules; no provider URLs or Blob tokens reach the client
- [ ] No image URLs, file names, emails, or passwords logged
- [ ] Rate limits unchanged or tested
- [ ] No new dependency, or the team approved it
