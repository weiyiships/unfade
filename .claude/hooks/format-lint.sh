#!/usr/bin/env bash
# PostToolUse (Edit|Write): format the edited file with Prettier, then lint it
# with ESLint. Lint errors exit 2 so Claude sees them and fixes them.
set -uo pipefail

file=$(jq -r '.tool_response.filePath // .tool_input.file_path // empty')
[ -z "$file" ] || [ ! -f "$file" ] && exit 0

root="${CLAUDE_PROJECT_DIR:-$(pwd)}"
cd "$root" || exit 0
case "$file" in "$root"/*) ;; *) exit 0 ;; esac   # only files in this repo

bin="$root/node_modules/.bin"
[ -x "$bin/prettier" ] && "$bin/prettier" --write --ignore-unknown --log-level warn "$file" >/dev/null

case "$file" in
  *.ts|*.tsx|*.js|*.jsx|*.mjs|*.cjs)
    if [ -x "$bin/eslint" ]; then
      if ! out=$("$bin/eslint" --no-warn-ignored "$file" 2>&1); then
        echo "ESLint found problems in $file (already Prettier-formatted):" >&2
        echo "$out" >&2
        exit 2
      fi
    fi ;;
esac
exit 0
