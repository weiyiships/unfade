#!/usr/bin/env bash
# Stop: before Claude finishes, run typecheck + tests if code changed.
# On failure, block the stop and hand the errors back to Claude to fix.
set -uo pipefail

input=$(cat)
# Already continuing because of this hook once: don't loop forever.
[ "$(jq -r '.stop_hook_active // false' <<<"$input")" = "true" ] && exit 0

root="${CLAUDE_PROJECT_DIR:-$(pwd)}"
cd "$root" || exit 0

# Only gate when source/test/config code has uncommitted changes.
changed=$(git status --porcelain -- src drizzle scripts '*.ts' '*.tsx' '*.mjs' 2>/dev/null)
[ -z "$changed" ] && exit 0

fail() {
  jq -n --arg r "$1" '{decision: "block", reason: $r}'
  exit 0
}

if ! out=$(npm run --silent typecheck 2>&1); then
  fail "Quality gate: 'npm run typecheck' failed. Fix these errors before finishing:
$(tail -n 40 <<<"$out")"
fi

if ! out=$(npm test --silent 2>&1); then
  fail "Quality gate: 'npm test' failed. Fix the failing tests before finishing:
$(tail -n 60 <<<"$out")"
fi

echo '{"systemMessage": "Quality gate passed: typecheck + tests green."}'
