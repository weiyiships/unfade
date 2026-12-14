#!/usr/bin/env bash
# PreToolUse (Edit|Write|NotebookEdit) hook for Writer subagents. Writers may
# change application code, tests, and docs, but not the controls that review
# them: agent definitions, hooks, CI workflows, the PR template, Semgrep
# rules, or the Gitleaks pre-commit hook and config. Those change only in the
# main session, with the user. Runs in addition to protect-files.sh from
# settings.json. Exit 2 blocks the call.
set -euo pipefail

input=$(cat)
file=$(jq -r '.tool_input.file_path // .tool_input.notebook_path // empty' <<<"$input")
[ -z "$file" ] && exit 0

root="${CLAUDE_PROJECT_DIR:-$(pwd)}"
rel="${file#"$root"/}"

case "$rel" in
  .claude/agents/*|.claude/hooks/*|.claude/settings.json|.claude/settings.local.json|.github/*|.semgrep/*|.semgrepignore|.githooks/*|.gitleaks.toml|.gitleaksignore)
    echo "Blocked by agent-edit-guard: $rel is part of the review and security pipeline; Writers don't change it. Report the need to the orchestrator." >&2
    exit 2 ;;
esac
exit 0
