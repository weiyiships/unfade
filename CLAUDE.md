# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

# Unfade: Photo Restoration App

Web app where users upload old or damaged photos, restore them with an AI restoration API, compare before and after, and download the result. Account users also keep a history of past restorations. The PRD decides _what_ to build; this file decides _how_.

## Project references

Product requirements (imported so they are always in context):

@docs/PRD.md

- Scope and exclusions: PRD §3 Goals, §4 Non-goals
- What to build: PRD §6 User stories, §7 Functional requirements and acceptance criteria
- Quality bars: PRD §8 Non-functional requirements
- How the `/init` baseline was turned into this file: `docs/claude/init-iteration.md`
- Context management for long sessions: `docs/claude/context-management.md`
- Read-only access to the local dev database through the `unfade-db` MCP server (setup, tools, limits): `docs/claude/mcp-postgres.md`
- Browser checks at 375px, light and dark mode (Playwright MCP server): `docs/claude/mcp-playwright.md`
- Vercel deployment, preview URLs, and which env vars to set for Production and Preview: `docs/deployment.md`
- Subagents, the Writer/Reviewer loop, C.L.E.A.R. reviews, security audits, and Semgrep SAST: `docs/claude/multi-agent-workflow.md` (rules in "Agent delegation" below)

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

Definition of done for any task: `npm run lint && npm run format:check && npm run typecheck && npm test` passes.

## Technology stack

- **Framework:** Next.js 15+ App Router, React 19, TypeScript (`strict: true`)
- **UI:** Tailwind CSS 4 + shadcn/ui + lucide-react
- **AI restoration:** open-source models behind one provider interface: Replicate (default), Gemini, or `selfhosted` (the FastAPI restorer in `local-restorer/`). Replicate is the code default, but production uses `selfhosted`, run for free on a team member's computer behind a Cloudflare quick tunnel (`local-restorer/serve-public.sh`; see `docs/deployment.md`).
- **Image storage:** Vercel Blob, private access
- **Image conversion:** `sharp`, server-side, for PNG/JPEG downloads only (`src/lib/images/convert-image.ts`). A download already in the requested format is sent byte for byte unless a JPEG quality is asked for (export dialog, #74); conversions never resize.
- **Database:** Postgres (Neon via Vercel Marketplace) with Drizzle ORM and drizzle-kit migrations
- **Validation & auth:** Zod, `jose` (JWT cookies), bcryptjs (cost 12)
- **Testing:** Vitest + React Testing Library, Playwright
- **Deploy & CI:** Vercel, GitHub Actions

## Architecture decisions

These follow from the PRD and from platform limits. Change one only by updating this file in the same PR.

1. **Layering:** UI (`src/app`, `src/components`) → route handlers and server actions → `src/lib/*`. Business rules live only in pure functions in `src/lib/domain` (option ordering, job status transitions, upload validation rules). `src/lib/domain` imports nothing from Next.js, the database, or providers.
2. **Restoration provider adapter:** `src/lib/restoration/` defines a `RestorationProvider` interface (`start(job) → providerJobId`, `getStatus(providerJobId)`, `fetchOutput(outputUrl)`). `fetchOutput` downloads a finished result, because output URLs can need the provider's credentials. `selfhosted`, Replicate, Gemini, and a `FakeProvider` implement it, and `RESTORATION_PROVIDER` picks one. Providers are stateless: everything needed to poll lives in the provider job id, because any request or function instance may poll. When a provider runs one model per step (Replicate), `getStatus` starts the next step after the previous one succeeds and returns `{ status: "processing", providerJobId }` with a new id, which the caller stores. Because that call can start a paid prediction and providers may lack idempotency keys, only one request at a time may call `getStatus` for a job: the poll handler first claims the row with a short lease (a conditional update on `restorations.polling_until`, in `src/lib/restoration-jobs/`), and requests that don't get the lease just return the stored status. Each row records its `provider`, so a job is always polled by the adapter that started it. Code outside this folder never imports a provider SDK. Replicate is the default; the Gemini evaluation (#7, PRD milestone 4) can switch it without changes outside this folder.
3. **Direct-to-Blob uploads:** uploads go from the browser straight to Vercel Blob with client upload tokens. Vercel Functions cap request bodies at 4.5 MB and the PRD allows 10 MB photos, so image bytes never pass through a function. The token route (`POST /api/uploads`) enforces type (JPEG, PNG, WebP) and size (10 MB) and starts the visitor session. The browser uploads to `originals/<random uuid>.<ext>`: that unguessable pathname is the only link between a blob and its uploader, so no file names or other folders are allowed. Then `POST /api/photos` re-checks the stored blob's size and declared type, and, because Blob keeps whatever type the uploader declared, checks that the file's first bytes are that type (`detectImageType`). Only then does it create the `photo` row. `photos.original_url` is unique, so an upload becomes at most one photo. There is no `onUploadCompleted` webhook: it can't reach localhost and may arrive after the browser needs the photo id. The one exception to "no image bytes through a function" is the e2e-only `PUT /api/test/blob` (`src/lib/storage/fake-blob-api.ts`), which stands in for Blob's upload API when e2e sets `NEXT_PUBLIC_VERCEL_BLOB_API_URL`; it is a 404 unless `IMAGE_STORE=fake` outside production and Vercel.
4. **Async jobs + polling:** "Restore" creates a `restoration` row (`queued`) and starts the provider job. The client polls `GET /api/restorations/:id` every 2 to 3 seconds. That handler checks the provider, then moves the row through `queued → processing → succeeded | failed`. All transitions go through one `src/lib/domain` function. No WebSockets or queues in v1.
5. **Copy results into our storage:** provider output URLs are temporary. On success, copy the result into our private Blob store, save that URL, and never return a provider URL to the client.
6. **Fixed option pipeline:** combined options always run in the order restore → faces → colorize → upscale (PRD FR-3). Upscaling runs last so the slower models work on the smaller image.
7. **Private images:** images are served only through a route that checks ownership. Account users are identified by the auth JWT (`unfade_session`, HS256 with audience `unfade:user`, 7 days); when both cookies are valid, the user wins over the visitor. Visitors get an anonymous signed session cookie that owns their uploads for 24 hours (`unfade_visitor`, an HS256 JWT renewed on each upload; `photos.visitor_session_id` records the owner, and exactly one of `user_id` and `visitor_session_id` is set). Ownership is checked in the query itself (`src/lib/db/ownership.ts`), and every miss is the same 404. Image routes read through the `ImageStore` interface in `src/lib/storage/`, so stored URLs never leave the server. A daily Vercel Cron job (`GET /api/cron/cleanup-visitors`, which requires `Authorization: Bearer <CRON_SECRET>`) deletes visitor photos older than 24 hours from both Blob and Postgres, blobs first so an interrupted run is finished by the next one. It also deletes `originals/` and `results/` blobs older than 24 hours that no row points to. Account photos are excluded in every query (`user_id IS NULL`). Deleting a restoration (`DELETE /api/restorations/:id`, #17) removes its row and result blob, and also the photo and its original once no other restoration of that photo is queued, processing, or succeeded. There, rows go before blobs: if a blob delete fails, nothing points to the blob any more, so the cron removes it as a leftover and no entry is left with missing images.
8. **Secrets stay server-side:** provider, Blob, and DB credentials are read only in modules that start with `import "server-only"`. One exception: `drizzle.config.ts` runs in drizzle-kit, outside Next.js, so `src/lib/db/drizzle-env.ts` and `src/lib/db/db-env.ts` read `DATABASE_URL` without it. They only parse the env object they are given, and only `drizzle.config.ts`, `client.ts`, and each other import them.

## Coding conventions

- TypeScript strict. No `any`, `@ts-ignore`, non-null `!` on external data, or `console.log` (use the logger in `src/lib/log.ts`). Every route path that returns a 500 calls `logError(event, error)`, which writes the error's name, its cause's name, and its code (e.g. Postgres `42P01`), never the message or stack: Drizzle messages include query parameters. New events are added to `LogEvent`.
- Validate every external input (request bodies, params, provider responses, env) with Zod at the boundary. Share schemas between client and server from `src/lib/validation`.
- Files and folders in kebab-case; React components in PascalCase; named exports only (except Next.js route files).
- Server Components by default; add `"use client"` only for interactive pieces (upload dropzone, comparison slider, polling).
- Route handlers stay thin: parse → call `lib` → map the result to an HTTP response. Errors return `{ error: { code, message } }` with the correct status code.
- Database access only through `src/lib/db`. Schema changes go through drizzle-kit migrations; never edit an applied migration.
- UI is mobile-first at 375px, built from shadcn/ui components (`src/components/ui/`, `radix-nova` style, neutral tokens in `globals.css`; add more with `npx shadcn@latest add <name>`). Use the theme tokens (`bg-background`, `text-muted-foreground`, `bg-primary`, ...), never raw colors. Dark mode follows `prefers-color-scheme`, not a `.dark` class. Local changes to the generated components: controls keep a 44px minimum (`min-h-11`), light `--muted-foreground` and `--destructive` are darker than shadcn's to pass WCAG AA, and `DecorativeSpinner` adds no extra status region.
- Git: branch `<type>/<issue>-<description>` off `main`; Conventional Commits ending in the issue number, e.g. `feat(restoration): add replicate provider (#12)`.

## Testing strategy

- **Test-driven:** write the failing test first (red → green → refactor). A feature isn't done without tests.
- **Unit (Vitest):** colocated `*.test.ts(x)`. Cover `src/lib/domain` (option ordering, status transitions, file validation), Zod schemas, auth helpers, and components such as the comparison slider.
- **Provider adapters:** test against recorded or hand-written HTTP fixtures. **Tests never call a real AI provider.** Real calls cost money and are slow and nondeterministic.
- **Database and integration:** tests that touch Postgres use `setupTestDb()` from `src/lib/db/test-db.ts`. It runs PGlite (in-memory Postgres) with every committed migration applied, so constraints are tested against real Postgres with no network or `DATABASE_URL`. Route handler tests do the same, with `FakeProvider` and a stubbed Blob client. Assert database errors with `pgErrorCode()` and the `PG` codes in `src/lib/db/pg-error.ts`.
- **End-to-end (Playwright):** at 375px with `RESTORATION_PROVIDER=fake`, cover upload → restore → compare → download, signup and login → history → delete, and the error and retry paths. Include axe accessibility checks. The e2e servers run fully offline (`playwright.config.ts`, #20): `DATABASE_DRIVER=pglite` gives the dev server an in-memory database with every migration applied (`src/lib/db/test-driver.ts`, started by `src/instrumentation.ts`, refused in production and on Vercel), uploads go to the fake Blob API above, and a second server sets `FAKE_PROVIDER_FAIL_EVERY_FIRST=1` so the provider-failure spec sees a real failure, then a successful retry. Each test sends its own `x-vercel-forwarded-for`, so rate-limit buckets aren't shared. In `next dev` each route is its own bundle, so anything shared across requests in tests (the fake store, the test database) lives on `globalThis`.
- **Coverage:** 70% overall in CI; aim for 95% on `src/lib/domain`.
- **Fixtures:** small sample photos in `tests/fixtures/` (under 200 KB each, no real people's family photos).
- Never skip, delete, or weaken a test to make CI pass.

## Agent delegation

Subagents live in `.claude/agents/`. The procedure, the enforcement hooks, and the sources (course C.L.E.A.R. and Writer/Reviewer material, VoltAgent originals) are in `docs/claude/multi-agent-workflow.md`.

**Roles.** The main session orchestrates: it picks agents, relays findings, and does outward-facing steps (push, `gh pr create`) only with the user's OK. **Writers** (`backend-developer`, `frontend-developer`, `debugger`, `test-automator`, `performance-engineer`) change code and commit locally. **Reviewers** (`code-reviewer`, `security-auditor`, `architect-reviewer`, `penetration-tester`) are read-only and post findings as PR comments. `ui-designer` is a read-only advisor whose spec goes to the Writer.

**Which agents, by task.** One Writer per task. Add an optional agent only when its trigger applies.

| Task                                                                   | Writer (mandatory)                                                                            | Mandatory reviewers                                                                                    | Optional, only when triggered                                       |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| API route, server action, `src/lib`, provider, cron, `local-restorer/` | `backend-developer`                                                                           | `code-reviewer`; `security-auditor` if it touches a security area below                                | `architect-reviewer` (architecture trigger)                         |
| UI: page, component, client hook, styling, UI e2e                      | `frontend-developer`                                                                          | `code-reviewer`; `security-auditor` if it touches a security area below                                | `ui-designer` before a new screen, interaction pattern, or redesign |
| Full-stack feature                                                     | `backend-developer` for the API first, then `frontend-developer` (one at a time, same branch) | `code-reviewer`; `security-auditor` if it touches a security area below                                | `ui-designer`, `architect-reviewer`                                 |
| Bug with unknown cause, failing CI                                     | `debugger`                                                                                    | `code-reviewer`; `security-auditor` if the bug is in a security area                                   |                                                                     |
| Schema or migration change                                             | `backend-developer`                                                                           | `code-reviewer`, `architect-reviewer`, `security-auditor` if ownership or personal data columns change | `performance-engineer` for index or query-plan work                 |
| Tests only                                                             | `test-automator`                                                                              | `code-reviewer`                                                                                        |                                                                     |
| Measured performance task                                              | `performance-engineer`                                                                        | `code-reviewer`                                                                                        | `architect-reviewer` if a cache, queue, or service is proposed      |
| New dependency or external service (after the user approves it)        | the task's Writer                                                                             | `code-reviewer`, `security-auditor`, `architect-reviewer`                                              |                                                                     |
| Security fix                                                           | the Writer for that layer                                                                     | `code-reviewer`, `security-auditor`                                                                    | `penetration-tester` (below)                                        |
| Docs only, no code                                                     | none (main session)                                                                           | none                                                                                                   | `code-reviewer` on request                                          |

- **Security areas** (`security-auditor` is mandatory): authentication, sessions and cookies, authorization and ownership queries, input validation or Zod schemas at a boundary, API routes, uploads and Blob storage, secrets and env, rate limits, cron or test-only routes, the provider adapter, dependencies, `.github/workflows`.
- **Architecture trigger** (`architect-reviewer`): a change to an architecture decision above, the provider interface, the upload, storage, or ownership design, `src/lib` layering, or a new runtime dependency or service.
- **`penetration-tester`**: only when `security-auditor` recommends it for a HIGH or MEDIUM finding **and** the user authorizes it in the session. Only against the orchestrator's offline local server (PGlite, fake store, fake provider). Never against a deployment, preview, tunnel, provider, or third party.

**Rules.**

- The Reviewer runs in its own context on the pushed PR, reads the diff with `gh pr diff`, and posts a C.L.E.A.R. review (Context, Logic, Evidence, Architecture, Risk; course Week 11 definition) as a PR comment, round by round. **This runs automatically**: `.github/workflows/claude-review.yml` runs `code-reviewer` on every non-draft PR open, push, or ready-for-review, with read-only tools, and a separate job posts the comment and a Writer/Reviewer evidence record (`docs/claude/ci-code-review.md`). Delegate to `code-reviewer` locally only when CI can't run it (for example, no secret is configured), and don't do both for the same commit.
- Reviewers never modify code, commit, approve, or merge. All remediation goes back to a Writer with the exact finding ids (`CR-n`, `SEC-n`, `AR-n`, `PT-n`), and then the Reviewer re-reviews the new SHA. Stop and ask the user if a finding survives two rounds.
- Writers never push, post to GitHub, add dependencies, or edit `.claude/`, `.github/`, or `.semgrep/`. Hooks enforce this.
- Don't double up: no second reviewer for the same concern, and no agent for a trivial change the main session can make directly (docs, a one-line config fix). Don't run read-only reviewers before the PR exists, except `architect-reviewer` on a plan.
- Dependency scanning runs on every PR (`dependency-audit` job in `.github/workflows/ci.yml`): it fails on moderate+ `npm audit` findings in production dependencies, on high+ in any dependency, and on failed registry signatures, and it posts an `npm audit` comment. It never runs `npm audit fix`; upgrades are dependency PRs the team approves.
- Semgrep CE runs on every PR (`.github/workflows/semgrep.yml`); a new ERROR-severity finding fails the check. `security-auditor` triages new findings; suppress one only with `// nosemgrep: <rule> -- <reason>` after triage.
- The PR template's AI disclosure is filled from evidence: the AI share from `.github/scripts/ai-contribution.sh` with its method, the tool and models, the Writer and Reviewer identities, links to the audit and SAST comments, and real test results. Never fabricate a result, a percentage, or a human approval. "Human review" stays "Pending" until a team member reviews.
- A human team member reviews every PR before merge (C.L.E.A.R. step 4).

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
