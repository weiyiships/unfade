#!/usr/bin/env bash
# Semgrep Community Edition scan for Unfade, shared by CI
# (.github/workflows/semgrep.yml) and the security-auditor agent.
#
#   .github/scripts/semgrep-scan.sh [--baseline <git-ref>] [--out <dir>]
#
# Two passes, so test fixtures don't drown the report:
#   all     every tracked file, tests included: project rules, secrets,
#           GitHub Actions, Dockerfiles
#   app     application code only (tests and e2e excluded): OWASP Top 10,
#           TypeScript, React, Next.js, Node.js, JWT, Python
# With --baseline, each pass also runs diff-aware (--baseline-commit) and
# the script exits 1 if the change introduces an ERROR-severity finding.
# Findings that already exist on the baseline are reported, never gating.
# Writes <out>/{all,app}{,-new}.{json,sarif} and <out>/summary.md, and
# prints the summary. Never autofixes.
set -euo pipefail

baseline=""
out=""
while [ $# -gt 0 ]; do
  case "$1" in
    --baseline) baseline="$2"; shift 2 ;;
    --out) out="$2"; shift 2 ;;
    *) echo "usage: $0 [--baseline <git-ref>] [--out <dir>]" >&2; exit 64 ;;
  esac
done
[ -n "$out" ] || out=$(mktemp -d "${TMPDIR:-/tmp}/unfade-semgrep.XXXXXX")
mkdir -p "$out"

root=$(git rev-parse --show-toplevel)
cd "$root"

common=(--metrics=off --oss-only --disable-version-check --quiet --timeout 30)
all_cfg=(--config .semgrep/rules/unfade.yml --config p/secrets --config p/github-actions --config p/dockerfile)
app_cfg=(--config p/owasp-top-ten --config p/typescript --config p/react --config p/nextjs
         --config p/nodejsscan --config p/jwt --config p/python)
app_excl=(--exclude '*.test.ts' --exclude '*.test.tsx' --exclude 'e2e' --exclude 'src/test')

run() { # name, extra args...
  local name="$1"; shift
  # Semgrep exits 1 only with --error; other non-zero codes are real failures.
  semgrep scan "${common[@]}" "$@" \
    --json-output "$out/$name.json" --sarif-output "$out/$name.sarif" . >/dev/null
}

run all "${all_cfg[@]}"
run app "${app_cfg[@]}" "${app_excl[@]}"

summary_args=(--all "$out/all.json" --app "$out/app.json")
if [ -n "$baseline" ]; then
  base_sha=$(git rev-parse "$baseline")
  run all-new "${all_cfg[@]}" --baseline-commit "$base_sha"
  run app-new "${app_cfg[@]}" "${app_excl[@]}" --baseline-commit "$base_sha"
  summary_args+=(--new "$out/all-new.json" --new "$out/app-new.json" --baseline "$base_sha")
fi

python3 -I "$root/.github/scripts/semgrep-summary.py" "${summary_args[@]}" \
  --version "$(semgrep --version)" --head "$(git rev-parse HEAD)" >"$out/summary.md"
cat "$out/summary.md"
echo "Results: $out" >&2

if [ -n "$baseline" ]; then
  new_errors=$(jq -s '[.[].results[] | select(.extra.severity == "ERROR")] | length' "$out/all-new.json" "$out/app-new.json")
  if [ "$new_errors" -gt 0 ]; then
    echo "Semgrep: $new_errors new ERROR finding(s) introduced by this change." >&2
    exit 1
  fi
fi
