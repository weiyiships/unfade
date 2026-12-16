# Parallel run: error messages (#126, #127), 2026-12-16

Two workstreams improved Unfade's error messages at the same time, each in its own git worktree with its own Writer agents, issue, branch, and PR, then went through separate Reviewer agents. This file records what happened, from the commits, the agents' handoffs, and the GitHub comments. All times are UTC on 2026-12-16 unless marked otherwise. It contains no secrets, URLs other than GitHub links, or personal data.

## Setup

The orchestrator was the main Claude Code session (Claude Code 2.1.348, Claude Opus 5.5, `claude-opus-5-5`). It inspected the code at `b75062b` before planning. Gaps it found:

- **Upload:** every `upload()` rejection showed "Check your connection".
- **Downloads and exports:** plain links, so a failure never showed in the app.
- **Restoration:** every start failure, our own 5xx, and a missing provider job all said "the restoration service isn't responding".

| Workstream                                     | Issue                                                   | Branch                           | Worktree                                              | PR                                                    |
| ---------------------------------------------- | ------------------------------------------------------- | -------------------------------- | ----------------------------------------------------- | ----------------------------------------------------- |
| A: upload, image validation, download/export   | [#126](https://github.com/weiyiships/unfade/issues/126) | `fix/126-upload-download-errors` | `../unfade-err-upload` (sibling of the main checkout) | [#129](https://github.com/weiyiships/unfade/pull/129) |
| B: restoration start, polling, provider, retry | [#127](https://github.com/weiyiships/unfade/issues/127) | `fix/127-restoration-errors`     | `../unfade-err-restore`                               | [#128](https://github.com/weiyiships/unfade/pull/128) |

Both worktrees were created from `origin/main` (`b75062b`) at 2026-12-15T23:58:27Z. The only file both branches edit is `src/components/restore-panel.test.tsx` (different tests), so whichever PR merges second needs a small rebase.

## Timeline (overlapping development)

Writer windows are the first and last `date -u` each agent reported; commit times come from `git log` in UTC.

| Window (UTC)        | Workstream A (`unfade-err-upload`)                                                                 | Workstream B (`unfade-err-restore`)                 |
| ------------------- | -------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| 23:59:30 – 00:01:43 | `backend-developer`                                                                                | `backend-developer` 23:59:31 – 00:00:42             |
| 00:01:20 – 00:03:29 | (backend done 00:01:43; frontend starts 00:02:27)                                                  | `frontend-developer`                                |
| 00:02:27 – 00:09:11 | `frontend-developer`                                                                               | PR #128 opened, reviews running                     |
| 00:10:34 – 00:17:44 | PR #129 opened, reviews running                                                                    | review fixes (backend, frontend, backend, frontend) |
| ~00:19 – 00:21:58   | `frontend-developer` review fixes (stopped by the user during an e2e repeat run, after committing) | done                                                |
| 00:25:57 – 00:29:54 | `debugger` (e2e flake, no commits)                                                                 | done                                                |

Both lanes had Writers running at the same time from 23:59:30 to 00:03:29. Within a lane, the Writers ran one at a time on the same branch (backend first, then frontend), per the delegation matrix for full-stack work.

## Commits

Test-first commits come first in each pair.

**Workstream A** (`fix/126-upload-download-errors`)

| SHA       | Time (UTC) | Writer             | Kind           | Subject                                                              |
| --------- | ---------- | ------------------ | -------------- | -------------------------------------------------------------------- |
| `ee92a62` | 00:00:56   | backend-developer  | test-first     | expect specific upload and download error messages                   |
| `363c9f0` | 00:01:43   | backend-developer  | implementation | name the real cause in upload and download errors                    |
| `11fef72` | 00:04:38   | frontend-developer | test-first     | expect accurate upload and download failure messages in the UI       |
| `19715bb` | 00:07:37   | frontend-developer | implementation | show the real cause of upload and download failures                  |
| `21e75bd` | 00:20:19   | frontend-developer | test-first     | pin neutral download text, object URL cleanup, and Try again wording |
| `c16c49c` | 00:21:58   | frontend-developer | review fix     | neutral download text, safer object URL cleanup, image-only saves    |

**Workstream B** (`fix/127-restoration-errors`)

| SHA       | Time (UTC) | Writer             | Kind           | Subject                                                           |
| --------- | ---------- | ------------------ | -------------- | ----------------------------------------------------------------- |
| `0c99f88` | 00:00:02   | backend-developer  | test-first     | classify start failures by evidence                               |
| `7d560cc` | 00:00:40   | backend-developer  | implementation | classify start failures instead of blaming an outage              |
| `78e7608` | 00:01:54   | frontend-developer | test-first     | expect honest start and poll failure copy in the client           |
| `2adf5d1` | 00:03:29   | frontend-developer | implementation | show the unknown fallback for 5xx and failed rows without a cause |
| `94eb3e6` | 00:10:45   | backend-developer  | test-first     | expect non-retryable provider start errors to be logged           |
| `e9d23e3` | 00:10:46   | backend-developer  | review fix     | log non-retryable provider start errors                           |
| `d4a8743` | 00:12:53   | frontend-developer | test-first     | expect a start 404 to say the photo is gone                       |
| `e18973a` | 00:13:15   | frontend-developer | review fix     | say the photo is gone when starting answers 404                   |
| `f77ea9b` | 00:13:32   | backend-developer  | review fix     | restore console spies                                             |
| `d9929fc` | 00:17:44   | frontend-developer | review fix     | move the start error comment to its branch (comment only)         |

`94eb3e6` and `e9d23e3` are one second apart, which can't hold a test run in between. So the orchestrator checked the red step itself: at `94eb3e6`, `start-restoration.test.ts` gave 1 failed / 12 passed against the old implementation.

## Agents and models

| Role              | Agent                                              | Model (agent frontmatter)    |
| ----------------- | -------------------------------------------------- | ---------------------------- |
| Orchestrator      | main session                                       | Claude Opus 5.5              |
| Writers           | `backend-developer`, `frontend-developer`          | `sonnet` (Claude Sonnet 5.5) |
| Bug investigation | `debugger`                                         | `sonnet` (Claude Sonnet 5.5) |
| Reviewers         | `code-reviewer`, `security-auditor`                | Opus (Claude Opus 5.5)       |
| CI reviewer       | `code-reviewer` in the "Claude PR review" workflow | `claude-opus-5-5`            |

Each Writer and Reviewer ran in its own subagent context. A Reviewer never edited code; every fix went back to a Writer with the finding ids.

## Reviews

The CI review workflow and the local reviewer each numbered findings from CR-1, so the CI ones are written "CI CR-n" here.

**PR #128 (workstream B)**

| Round | Head      | Review                                                                                      | Result                                                                                                                     |
| ----- | --------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| 1     | `2adf5d1` | [C.L.E.A.R. round 1](https://github.com/weiyiships/unfade/pull/128#issuecomment-7754194429) | 0 blocking. CR-1: a start 404 claimed "on our side". CR-2: non-retryable provider errors unlogged. CR-3, CR-4, CR-5 small. |
| 1     | `2adf5d1` | [Security round 1](https://github.com/weiyiships/unfade/pull/128#issuecomment-7754167560)   | HIGH 0 / MEDIUM 0 / LOW 1 (SEC-1, same as CR-2)                                                                            |
| 1     | `2adf5d1` | [CI review round 1](https://github.com/weiyiships/unfade/pull/128#issuecomment-7754156693)  | 0 blocking, 3 notes (CI CR-3: console spies never restored)                                                                |
| 2     | `f77ea9b` | [C.L.E.A.R. round 2](https://github.com/weiyiships/unfade/pull/128#issuecomment-7754345394) | 0 blocking; all fixed; new nit CR-6                                                                                        |
| 2     | `d9929fc` | [Security round 2](https://github.com/weiyiships/unfade/pull/128#issuecomment-7754383684)   | 0 / 0 / 0; SEC-1 resolved                                                                                                  |
| 3     | `d9929fc` | [CI review round 5](https://github.com/weiyiships/unfade/pull/128#issuecomment-7754396590)  | 0 findings                                                                                                                 |

Left open for the human reviewer: CI CR-2, a question about whether the poll give-up message should depend only on the last attempt.

**PR #129 (workstream A)**

| Round | Head      | Review                                                                                      | Result                                                                                                                          |
| ----- | --------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| 1     | `19715bb` | [CI review round 1](https://github.com/weiyiships/unfade/pull/129#issuecomment-7754279330)  | 0 blocking, 5 (CI CR-1: possible outage claim on network errors)                                                                |
| 1     | `19715bb` | [Security round 1](https://github.com/weiyiships/unfade/pull/129#issuecomment-7754292929)   | 0 / 0 / 1 (SEC-1: save only image responses)                                                                                    |
| 1     | `19715bb` | [C.L.E.A.R. round 1](https://github.com/weiyiships/unfade/pull/129#issuecomment-7754384590) | **1 blocking** (CR-6: no-response download blamed "our side"), 3 should fix, 2 nits; CR-8 disproved CI CR-1 from library source |
| 2     | `c16c49c` | [Security round 2](https://github.com/weiyiships/unfade/pull/129#issuecomment-7754706399)   | 0 / 0 / 0; SEC-1 resolved                                                                                                       |
| 2     | `c16c49c` | [CI review round 3](https://github.com/weiyiships/unfade/pull/129#issuecomment-7754721666)  | 0 blocking, 1 nit (CI CR-11: effect dependency array)                                                                           |
| 2     | `c16c49c` | [C.L.E.A.R. round 2](https://github.com/weiyiships/unfade/pull/129#issuecomment-7754727901) | 0 blocking; all fixed; CR-9 (download memory) accepted by design; new nit CR-11 (`invalid_upload` wording)                      |

Left open for the human reviewer: CR-11 and CI CR-11 (nits), and CI CR-4 (file name), which is deferred.

## Tests and CI

| PR   | Head      | Local (orchestrator re-run)                                                  | CI                                                                         |
| ---- | --------- | ---------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| #128 | `f77ea9b` | lint, format:check, typecheck pass; `npm test` 111 files / 1437 tests passed | at `d9929fc`: check, e2e, semgrep (0 new), dependency-audit, gitleaks pass |
| #129 | `c16c49c` | lint, format:check, typecheck pass; `npm test` 111 files / 1468 tests passed | at `c16c49c`: check, e2e, semgrep (0 new), dependency-audit, gitleaks pass |

What wasn't run locally, and why:

- **Workstream B e2e:** the e2e config reuses a server already listening on ports 3100/3101 outside CI. While A's Writer was running e2e, a B run could have tested A's code, so B relied on CI e2e.
- **A local e2e flake:** `restore-flow` "upload, restore, compare, and download a photo" failed 1 of 4 runs for the Writer. The `debugger` reproduced it at 7/15 on `c16c49c` and 3/15 on `origin/main`. Every failure was the axe `color-contrast` check on the zoom readout at `e2e/restore-flow.spec.ts:48`, before any download code runs. It's pre-existing and tracked in [#130](https://github.com/weiyiships/unfade/issues/130).

## AI contribution

`.github/scripts/ai-contribution.sh origin/main HEAD`: #128 at `d9929fc`, 10 commits, 341 added lines, 100%; #129 at `c16c49c`, 6 commits, 1376 added lines, 100%. No human-only commits.

## Mistakes and corrections

- **Library behavior:** the orchestrator first claimed that the Blob client turns every fetch `TypeError` into `BlobServiceNotAvailable`. The round 1 reviewer read the library source and showed that this happens only on the multipart path, which Unfade doesn't use. PR #129's body was corrected, and a test now guards the single-part assumption.
- **Vitest docs:** the orchestrator read a `.d.ts` comment to mean that `vi.restoreAllMocks` resets every `vi.fn`. The round 2 reviewer checked the installed source and showed that it restores only `vi.spyOn` spies.
- **Unrelated commit (#124/PR #125):** a separate PR in the same session briefly committed an unrelated local settings change. The CI reviewer caught it, and it was reverted in a new commit.

## Human review

Requested from the other partner on #128 and #129. Neither PR is approved or merged by an agent.
