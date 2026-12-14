#!/usr/bin/env bash
# PreToolUse (Bash) hook for the subagents in .claude/agents/. Each agent's
# frontmatter runs it with a profile:
#
#   writer    frontend-developer, backend-developer, debugger, test-automator,
#             performance-engineer: may build, test, and commit locally; may
#             not push, publish to GitHub, merge, deploy, or migrate.
#   reviewer  code-reviewer, security-auditor, architect-reviewer: read-only.
#             Allowlist of read commands and checks, plus posting PR comments.
#   pentest   penetration-tester: reviewer allowlist plus curl against
#             localhost only (the offline e2e / dev servers).
#   designer  ui-designer: read-only; no comments.
#
# `tools:` in agent frontmatter can't restrict Bash per command, so this hook
# is the per-command boundary. settings.json permissions still apply on top.
# Exit 2 blocks the call and shows stderr to the agent.
set -euo pipefail

profile="${1:-}"
input=$(cat)
cmd=$(jq -r '.tool_input.command // empty' <<<"$input")
[ -z "$cmd" ] && exit 0

deny() { echo "Blocked by agent-bash-guard ($profile): $1" >&2; exit 2; }

# Rules shared by every profile: never destructive, never ship.
shared_denies() {
  local c="$1"
  case "$c" in
    *"git push"*) deny "agents never push; the orchestrating session pushes after the user approves." ;;
    *"gh pr merge"*|*"gh pr close"*|*"gh pr ready"*|*"gh pr edit"*) deny "merging, closing, or editing PRs is a team member's job." ;;
    *"--approve"*|*"event\":\"APPROVE"*|*'"event": "APPROVE'*) deny "agents never approve PRs; human approval is never simulated." ;;
    *"git reset --hard"*|*"git clean"*|*"git checkout -- "*|*"git restore"*|*"rm -rf"*|*"rm -fr"*) deny "destructive command." ;;
    *"vercel"*|*"db:migrate"*|*"drizzle-kit push"*|*"drizzle-kit migrate"*) deny "deploys and migrations need a team member." ;;
  esac
  # A path to an env file (but not .env.example, and not `process.env`).
  if [[ "$c" =~ (^|[[:space:]/\'\"=])\.env(\.[A-Za-z0-9_-]+)?([[:space:]\'\"]|$) ]] && [[ "$c" != *".env.example"* ]]; then
    deny "env files hold secrets."
  fi
}

# One plain command: no chaining, pipes, substitution, or redirection. This
# keeps the allowlist meaningful (no `allowed && anything`).
single_command() {
  local c="$1"
  [[ "$c" == *$'\n'* ]] && deny "one command per call (multi-line input is only allowed for PR comment heredocs)."
  [[ "$c" =~ (\;|\&\&|\|\||\||\`|\$\(|\>|\<|\&$) ]] && deny "one plain command per call: no ; && || | \` \$( ) or redirection."
  return 0
}

# PR comments are posted with a quoted heredoc so the body is never expanded:
#   gh pr comment <n> --body-file - <<'AGENT_COMMENT_EOF'
#   ...markdown...
#   AGENT_COMMENT_EOF
# or, for a review with inline comments (event COMMENT only):
#   gh api --method POST repos/<owner>/<repo>/pulls/<n>/reviews --input - <<'AGENT_COMMENT_EOF'
#   {...json...}
#   AGENT_COMMENT_EOF
# The delimiter may appear only as the final line, so the body cannot end the
# heredoc early and smuggle in a second command.
is_comment_heredoc() {
  local c="$1" first last body
  first=${c%%$'\n'*}
  last=${c##*$'\n'}
  [ "$first" = "$c" ] && return 1
  [ "$last" = "AGENT_COMMENT_EOF" ] || return 1
  body=${c#*$'\n'}
  body=${body%$'\n'*}
  grep -qx 'AGENT_COMMENT_EOF' <<<"$body" && return 1
  if [[ "$first" =~ ^gh\ pr\ comment\ [0-9]+\ --body-file\ -\ \<\<\'AGENT_COMMENT_EOF\'$ ]]; then
    return 0
  fi
  if [[ "$first" =~ ^gh\ api\ --method\ POST\ repos/[A-Za-z0-9_.{}-]+/[A-Za-z0-9_.{}-]+/pulls/[0-9]+/reviews\ --input\ -\ \<\<\'AGENT_COMMENT_EOF\'$ ]]; then
    grep -Eq '"event"[[:space:]]*:[[:space:]]*"COMMENT"' <<<"$body" || deny "reviews must use event COMMENT (never APPROVE or REQUEST_CHANGES)."
    return 0
  fi
  return 1
}

read_only_allowed() {
  local c="$1"
  # Read-only git and GitHub queries.
  [[ "$c" =~ ^git\ (status|diff|log|show|rev-parse|ls-files|ls-tree|merge-base|blame|cat-file)(\ |$) ]] && return 0
  # `git branch <name>` creates a branch, so only listing forms.
  [[ "$c" =~ ^git\ branch(\ (--show-current|-a|-r|-v|-vv|--list|--all|--remotes|--contains\ [A-Za-z0-9_./-]+))*$ ]] && return 0
  [[ "$c" =~ ^git\ fetch\ (-q\ )?origin(\ [A-Za-z0-9_./-]+)*$ ]] && return 0
  [[ "$c" =~ ^gh\ (pr|issue)\ (view|diff|list|checks)(\ |$) ]] && return 0
  [[ "$c" =~ ^gh\ run\ (view|list)(\ |$) ]] && return 0
  if [[ "$c" =~ ^gh\ api\ ([A-Za-z0-9_./?=\&{}-]+)(\ --paginate)?(\ --jq\ \'[^\']*\')?$ ]]; then
    [[ "$c" == *"--method"* || "$c" == *" -X"* || "$c" == *" -f "* || "$c" == *" -F "* ]] && return 1
    return 0
  fi
  # Project checks (CLAUDE.md "Commands"); none of them write source files.
  [[ "$c" =~ ^npm\ (test|run\ (lint|format:check|typecheck|test|test:coverage|db:check))$ ]] && return 0
  [[ "$c" =~ ^npx\ vitest\ run(\ [A-Za-z0-9_./:\"\'\ -]+)?$ ]] && return 0
  # SAST: Semgrep CE, reporting only (no autofix, no output files).
  if [[ "$c" =~ ^semgrep\ (scan|--version|--test)(\ |$) ]]; then
    [[ "$c" == *"--autofix"* || "$c" == *"-a "* || "$c" == *" -o "* || "$c" == *"--output"* ]] && deny "semgrep may only report: no --autofix or --output."
    return 0
  fi
  # Repo scripts that only read the tree and write to a temp dir.
  [[ "$c" =~ ^\.github/scripts/semgrep-scan\.sh(\ --baseline\ [A-Za-z0-9_./-]+)?$ ]] && return 0
  [[ "$c" =~ ^\.github/scripts/ai-contribution\.sh(\ [A-Za-z0-9_./~^-]+){0,2}$ ]] && return 0
  # Plain inspection.
  [[ "$c" =~ ^(ls|wc|grep|rg|head|tail|cat|file|jq)(\ |$) ]] && return 0
  [[ "$c" =~ ^npm\ (ls|audit)(\ |$) ]] && [[ "$c" != *"fix"* ]] && return 0
  return 1
}

# A well-formed comment heredoc is checked on its own terms: its first line is
# matched exactly, and the quoted body is data, so a review that quotes
# `rm -rf` or `git push` is still postable.
case "$profile" in
  reviewer|pentest) is_comment_heredoc "$cmd" && exit 0 ;;
esac

shared_denies "$cmd"

case "$profile" in
  writer)
    # Writers have Edit/Write anyway, so the hook only fences off publishing
    # and the review pipeline. Pushing and PR creation stay with the
    # orchestrating session and the user.
    case "$cmd" in
      *"gh pr create"*|*"gh pr comment"*|*"gh pr review"*|*"gh release"*|*"gh issue create"*|*"gh issue comment"*|*"gh issue edit"*|*"gh issue close"*) deny "writers don't post to GitHub; return your summary to the orchestrator." ;;
      *"gh api"*"--method"*|*"gh api"*" -X"*|*"gh api"*" -f "*|*"gh api"*" -F "*|*"gh api"*"--input"*) deny "writers only read from the GitHub API." ;;
      *"npm install"*|*"npm i "*|*"npm uninstall"*|*"npx shadcn"*) deny "ask the user before adding or removing a dependency (CLAUDE.md Do's); report it to the orchestrator." ;;
      *"git commit"*"--no-verify"*|*"git commit"*"-n "*) deny "don't skip commit hooks." ;;
      *[cC][oO][rR][eE].[hH][oO][oO][kK][sS][pP][aA][tT][hH]*|*".githooks"*|*".gitleaks"*) deny "writers may not change or bypass the secret scan (pre-commit hook, Gitleaks config)." ;;
      *"git switch main"*|*"git checkout main"*) deny "work on the feature branch; never commit to main." ;;
      *".claude/agents"*|*".claude/hooks"*|*".github/workflows"*|*".semgrep"*) deny "writers may not change the agent, hook, CI, or SAST configuration." ;;
    esac
    exit 0
    ;;
  reviewer|pentest|designer)
    single_command "$cmd"
    if [ "$profile" = pentest ] && [[ "$cmd" =~ ^curl\  ]]; then
      # Every URL in the command must be loopback.
      urls=$(grep -Eo 'https?://[^[:space:]"'\'']+' <<<"$cmd" || true)
      [ -z "$urls" ] && deny "curl needs an explicit http://localhost or http://127.0.0.1 URL."
      while read -r u; do
        [[ "$u" =~ ^https?://(localhost|127\.0\.0\.1|\[::1\])(:[0-9]+)?(/|$) ]] || deny "out of scope target $u: penetration tests run only against local servers."
      done <<<"$urls"
      [[ "$cmd" =~ (-o\ |--output|-O\ |--remote-name|-T\ |--upload-file|-K\ |--config) ]] && deny "curl may not read or write local files."
      exit 0
    fi
    read_only_allowed "$cmd" && exit 0
    deny "not on the read-only allowlist. Reviewers never modify code: report the finding and the orchestrator delegates the fix to the Writer."
    ;;
  *)
    deny "unknown profile '$profile' (expected writer, reviewer, pentest, designer)."
    ;;
esac
