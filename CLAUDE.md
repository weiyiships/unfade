# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

# Unfade: Photo Restoration App

Web app where users upload old or damaged photos, restore them with an AI restoration API, compare before and after, and download the result. Account users also keep a history of past restorations. The PRD decides _what_ to build; this file and the guidance it imports decide _how_. Stack: Next.js App Router, TypeScript, Postgres with Drizzle, Vercel Blob, deployed on Vercel.

## Imported guidance

These files are loaded with this one, so they are always in context:

- Product requirements: scope and non-goals (§3, §4), user stories (§6), functional requirements and acceptance criteria (§7), non-functional requirements (§8)

@docs/PRD.md

- Technology stack and architecture decisions 1–8 (code comments cite them as "CLAUDE.md decision N")

@docs/claude/architecture.md

- Testing strategy: test-first, unit, provider fixtures, PGlite integration tests, offline e2e, coverage

@docs/claude/testing.md

- Security: OWASP Top 10 risks for Unfade, implemented protections, and known gaps

@docs/claude/security.md

- Agents: delegation matrix and rules, Writer/Reviewer loop, C.L.E.A.R. reviews, security audits, dependency scanning, Semgrep SAST

@docs/claude/multi-agent-workflow.md

## Operational guides and logs

Read these when the task needs them; they are not imported.

- Vercel deployment, preview URLs, and which env vars to set for Production and Preview: `docs/deployment.md`
- The automatic CI code review (secrets, permissions, trust boundary, evidence, verification): `docs/claude/ci-code-review.md`
- Secret scanning with Gitleaks (setup for each partner and worktrees, blocked commits, false positives, upgrades): `docs/secret-scanning.md`
- Read-only access to the local dev database through the `unfade-db` MCP server (setup, tools, limits): `docs/claude/mcp-postgres.md`
- Browser checks at 375px, light and dark mode (Playwright MCP server): `docs/claude/mcp-playwright.md`
- Context management for long sessions: `docs/claude/context-management.md`
- How the `/init` baseline was turned into this file: `docs/claude/init-iteration.md`
- How the project skills were built and tested: `docs/claude/skills-iteration.md`

## Project status

The P0 build (PRD milestone 3) is under way: upload, restore, compare, download, auth, and history are merged. Every command below is a real `package.json` script. Don't claim a command passed until you have run it in this session.

## Commands

```bash
npm run dev            # Next.js dev server
npm run build          # production build
npm run lint           # ESLint
npm run format:check   # Prettier check (npm run format to fix)
npm run typecheck      # tsc --noEmit
npm test               # Vitest unit tests
npm run test:coverage  # unit tests with coverage; fails below 70% of lines (what CI runs)
npx vitest run src/lib/domain/restoration-options.test.ts   # one test file
npx vitest run -t "orders options"                          # tests by name
npm run test:e2e       # Playwright at 375px against two offline dev servers (:3100, :3101): PGlite, fake store, fake provider
npx playwright install chromium                             # once, before the first test:e2e
npm run db:generate    # drizzle-kit generate (new migration from schema)
npm run db:migrate     # apply migrations to DATABASE_URL
npm run db:check       # fail if schema.ts and drizzle/ migrations disagree (runs in CI)
.github/scripts/semgrep-scan.sh --baseline origin/main     # Semgrep CE SAST, as in CI (needs semgrep installed)
semgrep --test --metrics=off .semgrep/rules                # test the project Semgrep rules
.github/scripts/ai-contribution.sh origin/main HEAD        # AI share estimate for the PR template
bash .claude/hooks/tests/agent-bash-guard.test.sh          # test the agent permission hooks
npm audit --omit=dev --audit-level=moderate && npm audit --audit-level=high && npm audit signatures   # dependency gates, as in CI
python3 -I .github/scripts/review-evidence.py --repo weiyiships/unfade <pr>...   # Writer/Reviewer evidence from GitHub
brew install gitleaks && npm run hooks:install             # once per clone (all worktrees): Gitleaks pre-commit secret scan (docs/secret-scanning.md)
bash .githooks/tests/pre-commit.test.sh                    # test the pre-commit hook (synthetic secrets in a temp repo)
gitleaks git --redact --config .gitleaks.toml .            # full-history secret scan
```

## Definition of done

A task is done only when all of these hold on its head commit:

1. **Code checks:** `npm run lint && npm run format:check && npm run typecheck && npm test` passes (plus `npm run db:check` if the schema or migrations changed, and `npm run test:e2e` if a user flow changed).
2. **Security checklist:** every applicable item in the PR template's "Security checklist" is ticked, and every other item is marked N/A with a reason.
3. **Required security scans pass:** Semgrep SAST (no new ERROR findings) and the `dependency-audit` job (npm audit gates and registry signatures). `security-auditor` triages new Semgrep findings.
4. **No unresolved blocking security findings:** every HIGH or MEDIUM `SEC-n` finding is fixed and re-audited, or the team records in the PR that it accepts the risk. When the delegation matrix requires a `security-auditor` audit, its latest round is linked in the PR.

## Coding conventions

- TypeScript strict. No `any`, `@ts-ignore`, non-null `!` on external data, or `console.log` (use the logger in `src/lib/log.ts`). Every route path that returns a 500 calls `logError(event, error)`, which writes the error's name, its cause's name, and its code (e.g. Postgres `42P01`), never the message or stack: Drizzle messages include query parameters. New events are added to `LogEvent`.
- Validate every external input (request bodies, params, provider responses, env) with Zod at the boundary. Share schemas between client and server from `src/lib/validation`.
- Files and folders in kebab-case; React components in PascalCase; named exports only (except Next.js route files).
- Server Components by default; add `"use client"` only for interactive pieces (upload dropzone, comparison slider, polling).
- Route handlers stay thin: parse → call `lib` → map the result to an HTTP response. Errors return `{ error: { code, message } }` with the correct status code.
- Database access only through `src/lib/db`. Schema changes go through drizzle-kit migrations; never edit an applied migration.
- UI is mobile-first at 375px, built from shadcn/ui components (`src/components/ui/`, `radix-nova` style, neutral tokens in `globals.css`; add more with `npx shadcn@latest add <name>`). Use the theme tokens (`bg-background`, `text-muted-foreground`, `bg-primary`, ...), never raw colors. Dark mode follows `prefers-color-scheme`, not a `.dark` class. Local changes to the generated components: controls keep a 44px minimum (`min-h-11`), light `--muted-foreground` and `--destructive` are darker than shadcn's to pass WCAG AA, and `DecorativeSpinner` adds no extra status region.
- Git: branch `<type>/<issue>-<description>` off `main`; Conventional Commits ending in the issue number, e.g. `feat(restoration): add replicate provider (#12)`.

## OWASP Top 10 awareness

Every change that handles input, identity, data, or outbound requests is checked against the OWASP Top 10 (2021). The short version for Unfade:

- **A01 Access control:** check ownership in the query (`src/lib/db/ownership.ts`), return the same 404 for every miss, and serve images only through owner-checked routes.
- **A02 Cryptography:** bcryptjs cost 12 for passwords; HS256 JWTs with a pinned algorithm and an audience; `httpOnly` cookies. Never roll your own crypto.
- **A03 Injection:** Drizzle queries only, never `sql.raw` with values; Zod at every boundary; no raw HTML from user input.
- **A04 Insecure design:** rate-limit anything that costs money or guesses passwords; re-check uploads after they land.
- **A05 Misconfiguration:** secrets only in `server-only` modules and never committed (Gitleaks pre-commit hook and CI); test-only code refuses production and Vercel.
- **A06 Components:** no new dependency without approval; keep the `dependency-audit` gates green.
- **A07 Authentication:** generic login errors, login rate limit, sessions that expire.
- **A08 Integrity:** pinned actions and lockfile installs; reviewers and CI rules can't be changed by the PR they review.
- **A09 Logging:** log with `logError` (names and codes only), never personal data.
- **A10 SSRF:** fetch only allowlisted provider hosts and paths.

Which protections exist, where, and which gaps remain (for example, no CSP or security headers, no rate limit on signup, no server-side session revocation) are in `docs/claude/security.md`. Don't claim a protection that isn't listed there as implemented.

## Agent delegation

The roles, the matrix of which Writer and Reviewers each task needs, the security areas that make `security-auditor` mandatory, and the rules (Reviewers never modify code; Writers never push; never fabricate disclosure results or human approval) are in `docs/claude/multi-agent-workflow.md` "Agent delegation", imported above.

## Do's

- Do check the PRD acceptance criteria for the story you're working on, and list them as a checklist in the PR.
- Do keep the provider choice behind the adapter, and add new restoration options there and in the domain pipeline order.
- Do show progress, error, and retry states for every restoration (PRD FR-2). Retry reuses the uploaded photo.
- Do rate-limit restoration and login endpoints server-side (PRD FR-2, FR-7). Limits are sliding windows in the `rate_limits` table (`src/lib/db/rate-limits.ts`), keyed by an HMAC of the user id, the IP from `x-vercel-forwarded-for` (visitors), or the email (login), never the raw value. Rules live in `src/lib/domain/rate-limits.ts`.
- Do delete both the original and the restored Blob when a restoration or photo is deleted.
- Do ask before adding a new dependency, external service, or paid API.

## Don'ts

- Don't build PRD §4 non-goals: manual editing tools, our own models, batch or video processing, payments, public galleries or sharing feeds, social login.
- Don't send image bytes through a Vercel Function body, and don't expose provider URLs, Blob tokens, or API keys to the client.
- Don't call a real restoration API in tests, CI, or scripts. Use `FakeProvider` unless the user explicitly asks for a live run.
- Don't log image URLs, file names, emails, or passwords. Uploaded photos are personal family data.
- Don't use photos for anything except the user's own restoration (PRD §8), and don't commit real user photos.
- Don't use `export const runtime = "edge"`. Use the default Node.js runtime.
- Don't commit to `main`, force-push, merge or close PRs, or run production deploys or migrations unless a team member asks.

## Stick to the truth

- Don't feel you have to please me. Say no or contradict me if I'm wrong.
- Tell me when you don't know something or aren't confident instead of making things up.
- Base answers on evidence (code, docs, command output) unless I say otherwise. Check library APIs against installed docs, not memory.
