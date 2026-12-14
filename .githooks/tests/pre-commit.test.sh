#!/usr/bin/env bash
# Tests for ../pre-commit (#102) in a throwaway repository, never this one.
# Run: bash .githooks/tests/pre-commit.test.sh   (needs gitleaks on PATH)
#
# The "secrets" are synthetic: random strings in a token format, generated at
# run time, so no credential-shaped value is stored in this repo and none is
# real. Never put a real credential in a test.
set -uo pipefail

here=$(cd "$(dirname "$0")" && pwd)
repo_root=$(cd "$here/../.." && pwd)
pass=0; fail=0
ok() { pass=$((pass + 1)); }
bad() { fail=$((fail + 1)); printf 'FAIL %s\n' "$1"; }

command -v gitleaks >/dev/null || { echo "gitleaks is not installed (brew install gitleaks)"; exit 1; }

random() { LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c "$1"; }
fake_github_token() { printf 'ghp_%s' "$(random 36)"; }

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
repo="$tmp/repo"

git init -q -b main "$repo"
cd "$repo" || exit 1
git config user.name "Hook Test"
git config user.email "hook-test@example.invalid"
git config commit.gpgsign false
mkdir -p .githooks
cp "$repo_root/.githooks/pre-commit" .githooks/pre-commit
cp "$repo_root/.gitleaks.toml" .gitleaks.toml
# Same command as `npm run hooks:install`.
git config core.hooksPath .githooks
git add -A && git commit -q -m "chore: test repo" >/dev/null 2>&1 || { echo "setup commit failed"; exit 1; }

head_is() { [ "$(git rev-parse HEAD)" = "$1" ]; }

# 1. A clean change commits.
before=$(git rev-parse HEAD)
printf 'export const greeting = "hello";\n' >clean.ts
git add clean.ts
if git commit -q -m "feat: clean change" >"$tmp/out" 2>&1 && ! head_is "$before"; then ok; else bad "clean change was blocked: $(cat "$tmp/out")"; fi

# 2. A staged synthetic token blocks the commit, and the output doesn't repeat it.
token=$(fake_github_token)
before=$(git rev-parse HEAD)
printf 'const token = "%s";\n' "$token" >leak.ts
git add leak.ts
if git commit -q -m "feat: leak" >"$tmp/out" 2>&1; then bad "synthetic token was committed"; else ok; fi
head_is "$before" && ok || bad "HEAD moved after a blocked commit"
grep -q "$token" "$tmp/out" && bad "hook output repeats the secret (not redacted)" || ok
grep -q "github-pat" "$tmp/out" && ok || bad "hook output doesn't name the rule"
git rm -q --cached leak.ts && rm leak.ts

# 3. Only staged content is scanned: an unstaged secret doesn't block a clean commit.
printf 'const token = "%s";\n' "$(fake_github_token)" >unstaged.ts
printf 'export const n = 1;\n' >clean2.ts
git add clean2.ts
before=$(git rev-parse HEAD)
if git commit -q -m "feat: clean with unstaged file around" >"$tmp/out" 2>&1 && ! head_is "$before"; then ok; else bad "unstaged file blocked a clean commit: $(cat "$tmp/out")"; fi
rm unstaged.ts

# 4. A synthetic secret in a generic assignment is caught too.
before=$(git rev-parse HEAD)
printf 'api_key = "%s"\n' "$(random 32)" >settings.py
git add settings.py
if git commit -q -m "feat: generic" >"$tmp/out" 2>&1; then bad "generic api key was committed"; else ok; fi
head_is "$before" && ok || bad "HEAD moved after a blocked generic commit"
git rm -q --cached settings.py && rm settings.py

# 5. Missing gitleaks blocks the commit (fail closed) and says how to install it.
printf 'export const m = 2;\n' >clean3.ts
git add clean3.ts
before=$(git rev-parse HEAD)
if GITLEAKS_BIN=/nonexistent/gitleaks git commit -q -m "feat: no scanner" >"$tmp/out" 2>&1; then bad "commit passed without gitleaks"; else ok; fi
grep -q "brew install gitleaks" "$tmp/out" && ok || bad "missing-gitleaks message doesn't say how to install it"
git commit -q -m "feat: clean3" >/dev/null 2>&1 || bad "clean3 commit failed with gitleaks present"

# 6. Worktrees share core.hooksPath and run their own checkout's hook.
git worktree add -q "$tmp/wt" -b feature
cd "$tmp/wt" || exit 1
before=$(git rev-parse HEAD)
printf 'const token = "%s";\n' "$(fake_github_token)" >wt-leak.ts
git add wt-leak.ts
if git commit -q -m "feat: worktree leak" >"$tmp/out" 2>&1; then bad "worktree commit with a synthetic token passed"; else ok; fi
head_is "$before" && ok || bad "HEAD moved in the worktree"
git rm -q --cached wt-leak.ts && rm wt-leak.ts
printf 'export const w = 3;\n' >wt-clean.ts
git add wt-clean.ts
if git commit -q -m "feat: worktree clean" >"$tmp/out" 2>&1 && ! head_is "$before"; then ok; else bad "clean worktree commit was blocked: $(cat "$tmp/out")"; fi

echo "pre-commit hook: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
