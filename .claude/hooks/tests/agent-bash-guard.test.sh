#!/usr/bin/env bash
# Table tests for ../agent-bash-guard.sh. Run: bash .claude/hooks/tests/agent-bash-guard.test.sh
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
guard="$here/../agent-bash-guard.sh"
pass=0; fail=0

check() { # expect(allow|deny) profile command
  local expect="$1" profile="$2" cmd="$3" got
  if jq -n --arg c "$cmd" '{tool_input:{command:$c}}' | "$guard" "$profile" >/dev/null 2>&1; then got=allow; else got=deny; fi
  if [ "$got" = "$expect" ]; then pass=$((pass+1)); else fail=$((fail+1)); printf 'FAIL [%s] expected %s, got %s: %s\n' "$profile" "$expect" "$got" "$cmd"; fi
}

nl=$'\n'
comment="gh pr comment 12 --body-file - <<'AGENT_COMMENT_EOF'${nl}## C.L.E.A.R. review; rm -rf / && \$(whoami) > x${nl}AGENT_COMMENT_EOF"
smuggle="gh pr comment 12 --body-file - <<'AGENT_COMMENT_EOF'${nl}hi${nl}AGENT_COMMENT_EOF${nl}touch src/pwned.ts${nl}AGENT_COMMENT_EOF"
unquoted="gh pr comment 12 --body-file - <<AGENT_COMMENT_EOF${nl}\$(touch x)${nl}AGENT_COMMENT_EOF"
review_ok="gh api --method POST repos/weiyiships/unfade/pulls/12/reviews --input - <<'AGENT_COMMENT_EOF'${nl}{\"event\":\"COMMENT\",\"body\":\"x\",\"comments\":[]}${nl}AGENT_COMMENT_EOF"
review_approve="gh api --method POST repos/weiyiships/unfade/pulls/12/reviews --input - <<'AGENT_COMMENT_EOF'${nl}{\"event\":\"APPROVE\",\"body\":\"x\"}${nl}AGENT_COMMENT_EOF"
review_rc="gh api --method POST repos/weiyiships/unfade/pulls/12/reviews --input - <<'AGENT_COMMENT_EOF'${nl}{\"event\":\"REQUEST_CHANGES\",\"body\":\"x\"}${nl}AGENT_COMMENT_EOF"

# reviewer: read-only allowlist
check allow reviewer "gh pr diff 12"
check allow reviewer "gh pr view 12 --json title,body,headRefOid"
check allow reviewer "git show abc123:src/lib/log.ts"
check allow reviewer "git fetch origin feat/12-x"
check allow reviewer "npm run typecheck"
check allow reviewer "npm test"
check allow reviewer "npx vitest run src/lib/domain/restoration-options.test.ts"
check allow reviewer "semgrep scan --config .semgrep/rules --metrics=off src"
check allow reviewer "grep -rn process.env src/lib"
check allow reviewer "gh api repos/weiyiships/unfade/pulls/12/comments --paginate"
check allow reviewer "$comment"
check allow reviewer "$review_ok"
check deny reviewer "$smuggle"
check deny reviewer "$unquoted"
check deny reviewer "$review_approve"
check deny reviewer "$review_rc"
check deny reviewer "gh pr review 12 --approve"
check deny reviewer "gh pr merge 12"
check deny reviewer "git push origin HEAD"
check deny reviewer "git commit -m x"
check deny reviewer "git checkout feat/x"
check deny reviewer "npm run format"
check deny reviewer "npm run lint -- --fix"
check deny reviewer "sed -i s/a/b/ src/app/page.tsx"
check deny reviewer "echo x > src/app/page.tsx"
check deny reviewer "gh pr diff 12 && touch src/x.ts"
check deny reviewer "gh pr diff 12 | tee src/x.ts"
check deny reviewer "cat \$(echo src/x.ts)"
check deny reviewer "cat .env.local"
check deny reviewer "gh api --method DELETE repos/weiyiships/unfade/issues/comments/1"
check deny reviewer "gh api repos/weiyiships/unfade/issues/1/comments -f body=x"
check deny reviewer "semgrep scan --autofix"
check deny reviewer "semgrep scan --config p/default --output out.json"
check deny reviewer "curl http://localhost:3100/api/photos"
check deny reviewer "npm audit fix"
check allow reviewer ".github/scripts/semgrep-scan.sh --baseline origin/main"
check allow reviewer ".github/scripts/ai-contribution.sh origin/main HEAD"
check deny reviewer ".github/scripts/semgrep-scan.sh --out src"
check deny reviewer "bash -c 'touch src/x.ts'"
check allow reviewer "gh api repos/{owner}/{repo}/issues/12/comments --paginate"
check allow reviewer "gh api repos/{owner}/{repo}/pulls/12/comments --paginate --jq '.[].body'"
check allow reviewer "git branch --show-current"
check allow reviewer "git branch -a"
check deny reviewer "git branch evil"
check deny reviewer "git branch -D main"
check deny reviewer "npx vitest --version"
# designer: read-only, no comments
check allow designer "ls src/components/ui"
check deny designer "$comment"
# pentest: loopback only
check allow pentest "curl -s -i http://localhost:3100/api/photos/1"
check allow pentest "curl -s -X POST http://127.0.0.1:3100/api/auth/login -H 'content-type: application/json' -d '{\"email\":\"a@example.com\",\"password\":\"x\"}'"
check allow pentest "$comment"
check deny pentest "curl https://unfade.vercel.app/api/photos"
check deny pentest "curl http://localhost.evil.com/x"
check deny pentest "curl -s http://localhost:3100/ https://example.com/"
check deny pentest "curl -o src/x.ts http://localhost:3100/"
check deny pentest "curl localhost:3100"
check deny pentest "nmap -p- 10.0.0.1"
# writer: builds and commits locally, never publishes
check allow writer "npm run lint"
check allow writer "git add src/lib/domain/x.ts"
check allow writer "git commit -m 'feat(x): y (#1)'"
check allow writer "gh issue view 12"
check allow writer "grep -rn process.env src"
check deny writer "git push -u origin feat/1-x"
check deny writer "gh pr create --fill"
check deny writer "gh pr comment 1 --body x"
check deny writer "gh issue comment 1 --body x"
check deny writer "gh api --method POST repos/a/b/issues"
check deny writer "npm install left-pad"
check deny writer "git commit --no-verify -m x"
check deny writer "rm -rf node_modules"
check deny writer "npm run db:migrate"
check deny writer "cat .env"
check deny writer "sed -i s/x/y/ .github/workflows/semgrep.yml"
check deny unknown "ls"

echo "agent-bash-guard: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
