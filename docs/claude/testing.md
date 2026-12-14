# Testing strategy

Imported by `CLAUDE.md`. How Unfade is tested; the commands are in CLAUDE.md "Commands".

- **Test-driven:** write the failing test first (red → green → refactor). A feature isn't done without tests.
- **Unit (Vitest):** colocated `*.test.ts(x)`. Cover `src/lib/domain` (option ordering, status transitions, file validation), Zod schemas, auth helpers, and components such as the comparison slider.
- **Provider adapters:** test against recorded or hand-written HTTP fixtures. **Tests never call a real AI provider.** Real calls cost money and are slow and nondeterministic.
- **Database and integration:** tests that touch Postgres use `setupTestDb()` from `src/lib/db/test-db.ts`. It runs PGlite (in-memory Postgres) with every committed migration applied, so constraints are tested against real Postgres with no network or `DATABASE_URL`. Route handler tests do the same, with `FakeProvider` and a stubbed Blob client. Assert database errors with `pgErrorCode()` and the `PG` codes in `src/lib/db/pg-error.ts`.
- **End-to-end (Playwright):** at 375px with `RESTORATION_PROVIDER=fake`, cover upload → restore → compare → download, signup and login → history → delete, and the error and retry paths. Include axe accessibility checks. The e2e servers run fully offline (`playwright.config.ts`, #20): `DATABASE_DRIVER=pglite` gives the dev server an in-memory database with every migration applied (`src/lib/db/test-driver.ts`, started by `src/instrumentation.ts`, refused in production and on Vercel), uploads go to the fake Blob API (architecture decision 3), and a second server sets `FAKE_PROVIDER_FAIL_EVERY_FIRST=1` so the provider-failure spec sees a real failure, then a successful retry. Each test sends its own `x-vercel-forwarded-for`, so rate-limit buckets aren't shared. In `next dev` each route is its own bundle, so anything shared across requests in tests (the fake store, the test database) lives on `globalThis`.
- **Coverage:** 70% overall in CI; aim for 95% on `src/lib/domain`.
- **Fixtures:** small sample photos in `tests/fixtures/` (under 200 KB each, no real people's family photos).
- Never skip, delete, or weaken a test to make CI pass.
