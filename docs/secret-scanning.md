# Secret scanning with Gitleaks

Unfade checks for secrets (API keys, tokens, passwords, private keys) in two places (#102):

| Where      | What it scans                   | When                                      | Config                                                                     |
| ---------- | ------------------------------- | ----------------------------------------- | -------------------------------------------------------------------------- |
| Pre-commit | the staged changes only         | every `git commit`, before the commit     | `.githooks/pre-commit`, Gitleaks from Homebrew                             |
| CI         | the PR's commits (`base..head`) | every pull request and every push to main | `.github/workflows/secret-scan.yml`, pinned release with verified checksum |

Both use `.gitleaks.toml` (Gitleaks' default rules) and `.gitleaksignore`, and both redact secrets in their output. The hook catches a secret before it leaves your machine. CI catches what the hook missed: a clone without the hook installed, or a commit made with `--no-verify`. Semgrep's `p/secrets` ruleset also runs on every PR (`docs/claude/multi-agent-workflow.md`).

## Setup (each partner, once per clone)

macOS or Linux with Homebrew:

```bash
brew install gitleaks          # the hook uses whatever gitleaks is on PATH
gitleaks version               # CI pins 8.30.1; use 8.30.1 or newer
npm run hooks:install          # = git config core.hooksPath .githooks
```

Check it:

```bash
git config --get core.hooksPath          # prints: .githooks
bash .githooks/tests/pre-commit.test.sh  # prints: pre-commit hook: 13 passed, 0 failed
```

The test builds a throwaway repository in a temp folder and never touches yours. Its "secrets" are random strings in a token format, generated at run time, so they match no real account.

Without Homebrew (for example on Windows), download the release for your platform from <https://github.com/gitleaks/gitleaks/releases>, check its sha256 against the release's `gitleaks_<version>_checksums.txt`, and put the binary on `PATH`. On Windows, Git for Windows runs the hook with its bundled bash.

`core.hooksPath` replaces `.git/hooks`. If you had your own hooks there, move them into your own hooks folder or call them from yours. This repo had none.

## Worktrees

Install once in any checkout of the clone. All its worktrees share the setting.

- `git config core.hooksPath` writes to the clone's shared `.git/config`, which every worktree reads, so you don't need to run `npm run hooks:install` again in a new worktree.
- The path is relative, so each worktree runs the hook from **its own** checkout (`<worktree>/.githooks/pre-commit`). A hook change on one branch doesn't affect the others until they merge `main`.
- A branch created before this change has no `.githooks/` folder, and Git then runs **no** hook there, silently. Merge or rebase onto `main` to get it. CI still scans that branch's PR.
- A worktree uses the same `gitleaks` on `PATH`, so there's nothing else to install.

## When a commit is blocked

The hook prints each finding with the secret redacted, then blocks the commit:

```text
Finding:     const token = "REDACTED";
RuleID:      github-pat
File:        leak.ts
Line:        1
```

1. **A real secret:** unstage it (`git restore --staged <file>`), move it to `.env.local` (never committed) or to the hosting platform's secret settings, and read it from the environment. If it was ever pushed, pasted, or shared, **rotate it first**: removing it from Git doesn't make it secret again.
2. **A false positive:** see below. Don't bypass the hook with `--no-verify`: CI will fail on the same finding, and agent hooks block `--no-verify` for Writers.

If CI fails, the job summary lists the rule, file, line, and commit, without the value. A secret in a pushed commit must be rotated even if a later commit removes it.

## False positives

Use the narrowest fix, and say why in the same change. `security-auditor` reviews these changes, because they touch a security control:

1. **Test or example value on one line:** add a `gitleaks:allow` comment on that line, for example `const SECRET = "cronSecret0123456789abcdef"; // gitleaks:allow -- test value, not a credential`. Prefer values that are obviously fake, or generate them at run time.
2. **Finding already in history** (only `workflow_dispatch` full scans see old commits): add its fingerprint, `<commit>:<file>:<rule>:<line>`, to `.gitleaksignore` with a comment. The `Fingerprint` line of the report has it.
3. **A whole class of files that can never hold a secret:** an `[allowlist]` in `.gitleaks.toml` with the reason. This is a last resort.

Never allowlist a real secret: rotate it.

The two findings in history when this was set up were the `CRON_SECRET` test constants in `src/lib/cron/cron-auth.test.ts` and `src/lib/cleanup/cleanup-route.test.ts`. Both are marked `gitleaks:allow`, and their history fingerprints are in `.gitleaksignore`.

## Upgrading Gitleaks in CI

1. Pick the release and download its `gitleaks_<version>_checksums.txt` and `gitleaks_<version>_linux_x64.tar.gz`, for example with `gh release download v<version> -R gitleaks/gitleaks -p '*checksums.txt' -p '*linux_x64.tar.gz'`.
2. Check that `shasum -a 256 gitleaks_<version>_linux_x64.tar.gz` matches the checksums file.
3. Update `GITLEAKS_VERSION` and `GITLEAKS_SHA256` in `.github/workflows/secret-scan.yml`, and the pinned values in `src/test/secret-scan-config.test.ts`.
4. Run `gitleaks git --redact --config .gitleaks.toml .` locally on the full history; a new rule can flag old test values.

The CI job checks the archive's sha256 before it extracts or runs anything, so a changed or corrupted download fails the job.

## Limits

- The hook scans staged changes; it doesn't scan files you never stage, your shell history, or `.env*` files (which `.gitignore` excludes).
- Gitleaks matches known formats and high-entropy strings. It can miss a secret with an unusual format, so the rules in `CLAUDE.md` still apply: secrets live only in env vars, read in `server-only` modules.
- CI scans the PR's commits, not the whole history, so an old secret in history isn't flagged on every PR. Run the `Secret scan` workflow by hand (`workflow_dispatch`) for a full-history scan.
