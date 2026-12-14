#!/usr/bin/env bash
# Estimate the share of AI-generated code in a branch, for the PR template's
# AI disclosure. Usage: .github/scripts/ai-contribution.sh [base] [head]
# (defaults: origin/main, HEAD).
#
# Method: count lines added by each non-merge commit in base..head
# (git log --numstat), excluding generated files (lockfiles, drizzle/meta,
# snapshots). A commit counts as AI-generated when its message has a
# "Co-Authored-By: Claude" trailer, which Claude Code adds to every commit it
# makes. Limits, to state in the PR: a human edit squashed into an AI commit
# counts as AI, AI suggestions typed in by a human count as human, and
# deleted lines are ignored. Round the result; it is an estimate.
set -euo pipefail
base="${1:-origin/main}"
head="${2:-HEAD}"

ai=0; human=0; ai_commits=0; human_commits=0
for sha in $(git rev-list --no-merges "$base..$head"); do
  added=$(git show --numstat --format= "$sha" -- . \
    ':(exclude)package-lock.json' ':(exclude)drizzle/meta/**' ':(exclude)**/*.snap' \
    | awk '$1 ~ /^[0-9]+$/ { s += $1 } END { print s + 0 }')
  if git show -s --format=%B "$sha" | grep -qiE '^co-authored-by:.*claude'; then
    ai=$((ai + added)); ai_commits=$((ai_commits + 1))
  else
    human=$((human + added)); human_commits=$((human_commits + 1))
  fi
done
total=$((ai + human))
echo "Range: $base..$head"
echo "AI co-authored commits: $ai_commits ($ai added lines)"
echo "Human-only commits:     $human_commits ($human added lines)"
if [ "$total" -eq 0 ]; then
  echo "AI share: n/a (no added lines)"
else
  echo "AI share of added lines: $(( (ai * 100 + total / 2) / total ))%"
fi
