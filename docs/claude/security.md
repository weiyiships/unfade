# Security

Imported by `CLAUDE.md`. Project-specific risks for each OWASP Top 10 (2021) category, the protections that exist today, and the gaps that remain. `security-auditor` and `penetration-tester` use the same category numbers in their findings.

Rules for this file:

- A protection is listed only if the code, config, or CI job named next to it exists. If you remove or weaken one, update this file in the same PR.
- A gap stays listed until a merged PR closes it. Then move it to the protections with its location.
- Accepted risks and PRD §4 non-goals are listed as gaps with that reason, not hidden.

## Security acceptance criteria

They are part of the Definition of Done in `CLAUDE.md`: the applicable PR security checklist items, the required scans passing, and no unresolved blocking security findings. This file says which protections a checklist item or a finding can rely on.

## OWASP Top 10 (2021): Unfade's risks and protections

### A01 Broken Access Control

Risk: one user or visitor reads, downloads, or deletes another's photos; someone calls the cron or test-only routes.

Implemented:

- Ownership is checked in the query itself, and every miss is the same 404 (`src/lib/db/ownership.ts`, tested in `ownership.test.ts`; architecture decision 7).
- Images are served only through routes that check ownership, read through the `ImageStore` interface; Blob is private, and stored URLs never reach the client (`src/lib/storage/`, `src/lib/images/serve-image.ts`).
- Uploads go to `originals/<random uuid>.<ext>`; that unguessable pathname is the only link to the uploader (decision 3).
- The cron route requires `Authorization: Bearer <CRON_SECRET>`, compared with `timingSafeEqual`, and lets nobody in without a valid secret (`src/lib/cron/cron-auth.ts`).
- Test-only code refuses to run in production or on Vercel: the fake Blob API (`src/lib/storage/fake-blob-api.ts`) and the PGlite driver (`src/lib/db/test-driver.ts`).

Gaps:

- No Next.js middleware: each route handler must call the ownership helpers itself (PRD §9 mentions middleware; the code uses per-handler checks). No lint or Semgrep rule enforces that a new handler does.

### A02 Cryptographic Failures

Risk: password or session token compromise; photos exposed in transit or at rest.

Implemented:

- Passwords hashed with bcryptjs, cost 12, and limited to 72 bytes so bcrypt never silently truncates them (`src/lib/auth/password.ts`, `src/lib/validation/auth.ts`).
- Session and visitor tokens: HS256 JWTs with a pinned algorithm, a per-cookie audience, and an expiry (`src/lib/session/subject-token.ts`). Semgrep rules flag `decodeJwt` and `jwtVerify` without an audience (`.semgrep/rules/unfade.yml`).
- Cookies are `httpOnly`, `sameSite: "lax"`, and `secure` in production (`src/lib/session/request-owner.ts`).
- Rate-limit keys are an HMAC of the user id, IP, or email, never the raw value (`src/lib/rate-limit/keys.ts`).
- The self-hosted restorer URL must be `https`, except `http` on localhost (`src/lib/restoration/selfhosted-provider.ts`).

Gaps:

- The app sets no `Strict-Transport-Security` header itself; HTTPS relies on the hosting platform's defaults, which this repo doesn't configure or test.

### A03 Injection

Risk: SQL injection through Drizzle; XSS through user-supplied names and file names.

Implemented:

- Database access only through Drizzle in `src/lib/db` with parameterized queries; a Semgrep rule flags `sql.raw` with values.
- Zod validation of every external input at the boundary (`src/lib/validation`, provider response schemas).
- React escapes rendered text. Semgrep CE runs `p/owasp-top-ten`, `p/typescript`, `p/react`, `p/nextjs`, and `p/nodejsscan` on application code on every PR (`.github/scripts/semgrep-scan.sh`).

Gaps:

- No Content-Security-Policy as a second line of defense against XSS.

### A04 Insecure Design

Risk: abuse of the paid restoration provider; oversized or disguised uploads; visitor data kept longer than promised.

Implemented:

- Sliding-window rate limits: 10 restorations an hour per user or IP, 5 login attempts per email per 15 minutes (`src/lib/domain/rate-limits.ts`, `src/lib/db/rate-limits.ts`).
- A poll lease, so only one request at a time can call the provider for a job and start a paid step (decision 2).
- Uploads: type and size enforced at the token route, then re-checked against the stored blob, including its first bytes (`detectImageType`; decision 3).
- Visitor photos are deleted after 24 hours by the daily cron (decision 7).

Gaps:

- Signup (`POST /api/auth/signup`) and upload-token (`POST /api/uploads`) requests are not rate-limited; only restorations and login are.

### A05 Security Misconfiguration

Risk: debug or test paths reachable in production; responses cached or sniffed by the browser.

Implemented:

- Secrets are read only in `import "server-only"` modules (decision 8); a Semgrep rule flags server env in `"use client"` files.
- Test-only routes and drivers refuse production and Vercel (see A01).
- Image responses send `X-Content-Type-Options: nosniff` (`serve-image.ts`, `download-image.ts`); auth, upload, and restoration JSON responses send `Cache-Control: no-store`.
- The Node.js runtime only (no `runtime = "edge"`), enforced by a Semgrep rule.

Gaps:

- No app-wide security headers: no CSP, `frame-ancestors` or `X-Frame-Options`, `Referrer-Policy`, or `Permissions-Policy` in `next.config.ts` or middleware.

### A06 Vulnerable and Outdated Components

Implemented:

- The `dependency-audit` CI job: fails on moderate+ advisories in production dependencies, on high+ in any dependency, and on invalid registry signatures; installs with `npm ci --ignore-scripts` (`.github/workflows/ci.yml`).
- Dependabot version updates for npm, GitHub Actions, and `local-restorer/` pip (`.github/dependabot.yml`). Actions are pinned by commit SHA.

Gaps:

- No vulnerability scan of the `local-restorer/` Python dependencies in CI (no `pip-audit`), and `torch`, `torchvision`, `basicsr`, and `numpy` are deliberately pinned and ignored by Dependabot.
- Dependabot _security_ updates need an admin to turn them on in the repo settings; this repo doesn't record whether they are on.

### A07 Identification and Authentication Failures

Implemented:

- Generic "Invalid email or password" for every login failure, with a dummy bcrypt hash so an unknown email takes as long as a wrong password (`src/lib/auth/password.ts`, `log-in.ts`).
- Login rate limit (A04); password minimum of 8 characters.
- Auth routes accept only `application/json` bodies, which blocks login CSRF from cross-site forms (`src/lib/auth/auth-routes.ts`).
- Logout clears the session cookie.

Gaps:

- Sessions are stateless JWTs: logout clears the cookie in that browser, but a copied token stays valid until it expires (7 days). There is no server-side revocation.
- No MFA, email verification, or password reset: PRD §4 non-goals for v1 (accepted).

### A08 Software and Data Integrity Failures

Implemented:

- Lockfile installs, `npm audit signatures`, and SHA-pinned GitHub Actions.
- The AI review job runs with read-only permissions and with its rules restored from the base branch, and a separate job holds the only write permission (`.github/workflows/claude-review.yml`, `docs/claude/ci-code-review.md`).
- Agent hooks keep Writers out of `.claude/`, `.github/`, and `.semgrep/`, and keep every agent away from `.env*` files (`.claude/hooks/`).

Gaps:

- The round-1 security audit of the AI review workflow (PR #44) left SEC-1 (MEDIUM: prompt injection could exfiltrate the Claude secret) and SEC-2 to SEC-5 (LOW) open: <https://github.com/weiyiships/unfade/pull/44#issuecomment-7713807236>.

### A09 Security Logging and Monitoring Failures

Implemented:

- `logError` writes the error's name, its cause's name, and its code, never the message or stack, so no query parameters or personal data reach the logs (`src/lib/log.ts`). A Semgrep rule flags `console` logging.

Gaps:

- No alerting or monitoring beyond the hosting platform's function logs, and no audit log of logins, failed logins, or deletions.

### A10 Server-Side Request Forgery

Implemented:

- The server fetches only provider URLs it can verify: Replicate outputs must be `https` on `replicate.delivery` or a subdomain, and self-hosted outputs must be `/jobs/<32 hex>/output` under the configured restorer URL, so a provider token is never sent to another host (`src/lib/restoration/replicate-provider.ts`, `selfhosted-provider.ts`).

Gaps:

- None known. Any new server-side fetch of a URL that a caller or provider supplies needs the same allowlist and a test.

## Secrets detection

Implemented:

- Gitleaks pre-commit hook: scans the staged changes and blocks the commit on a finding, redacted; fails closed if Gitleaks is missing (`.githooks/pre-commit`, tested by `.githooks/tests/pre-commit.test.sh`; setup in `docs/secret-scanning.md`).
- Gitleaks in CI: the "Secret scan" workflow scans each PR's commits and each push to main with a pinned, sha256-verified release (`.github/workflows/secret-scan.yml`). Config: `.gitleaks.toml`, triaged false positives in `.gitleaksignore`.
- Writer agents can't edit the hook or config, change `core.hooksPath`, or commit with `--no-verify` (`.claude/hooks/agent-edit-guard.sh`, `agent-bash-guard.sh`).
- Semgrep `p/secrets` scans all tracked files on every PR, and its comment never repeats the matched text.
- `.env*` files are gitignored and blocked for agents (`.claude/hooks/protect-files.sh`, `agent-bash-guard.sh`).
- The local restorer compares its bearer token with `hmac.compare_digest` (`local-restorer/server.py`).

Gaps:

- The pre-commit hook is opt-in per clone (`npm run hooks:install`) and can be skipped with `git commit --no-verify` by a person; nothing verifies that a partner installed it. CI then catches the secret only after it is pushed, when it must be rotated.
- CI scans each PR's commits, not the whole history; a full-history scan runs only on manual `workflow_dispatch`.
