#!/usr/bin/env bash
# Table tests for ../agent-edit-guard.sh. Run: bash .claude/hooks/tests/agent-edit-guard.test.sh
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
guard="$here/../agent-edit-guard.sh"
root=/repo
pass=0; fail=0
check() {
  local expect="$1" path="$2" got
  if jq -n --arg f "$root/$path" '{tool_input:{file_path:$f}}' | CLAUDE_PROJECT_DIR=$root "$guard" >/dev/null 2>&1; then got=allow; else got=deny; fi
  if [ "$got" = "$expect" ]; then pass=$((pass+1)); else fail=$((fail+1)); echo "FAIL expected $expect, got $got: $path"; fi
}
check allow src/lib/domain/rate-limits.ts
check allow src/components/upload-card.tsx
check allow e2e/home.spec.ts
check allow CLAUDE.md
check allow docs/plans/12-x.md
check deny .claude/agents/code-reviewer.md
check deny .claude/hooks/agent-bash-guard.sh
check deny .claude/settings.json
check deny .github/workflows/semgrep.yml
check deny .github/pull_request_template.md
check deny .semgrep/rules/unfade.yml
check deny .semgrepignore
check deny .githooks/pre-commit
check deny .githooks/tests/pre-commit.test.sh
check deny .gitleaks.toml
check deny .gitleaksignore
echo "agent-edit-guard: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
