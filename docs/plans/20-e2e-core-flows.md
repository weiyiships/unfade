# Plan: #20 Cover core flows with Playwright end-to-end tests

## Context

CLAUDE.md testing strategy: "End-to-end (Playwright): at 375px with `RESTORATION_PROVIDER=fake`, cover upload → restore → compare → download, signup and login → history → delete, and the error and retry paths. Include axe accessibility checks." #4 (PR #50) added the Playwright harness, the `e2e` CI job, and one smoke test of the home page.

**#20 acceptance criteria** (word for word)

1. Upload → restore → compare → download
2. Signup and login → restoration history → delete
3. Error and retry paths: invalid file, provider failure, rate limit
4. All tests run at 375px with axe accessibility checks
5. E2E tests run in CI

**Explore findings** (`main` @ `aacec49`)

- **Done already:** criterion 5 (the `e2e` job in `ci.yml`), and the 375px project in `playwright.config.ts`. Only `e2e/home.spec.ts` exists.
- **Two prerequisites are missing.** Without them, no flow past the home page can run in CI:
  1. **No database.** `src/lib/db/client.ts` only speaks Neon's HTTP protocol (`drizzle-orm/neon-http`), and CI has no Neon database. A plain Postgres service container won't work with that driver.
  2. **Uploads go from the browser straight to Vercel Blob** (CLAUDE.md decision 3). `@vercel/blob/client`'s `upload()` sends the file to `https://vercel.com/api/blob`. `IMAGE_STORE=fake` only swaps the server's store, so in e2e the upload either needs a real Blob token or fails.
- **The delete flow (criterion 2) needs #17,** which is open in PR #52 and not merged yet.
- **The fake provider can fail, but nothing turns that on.** `new FakeProvider({ fail: true })` exists. `select-provider.ts` always builds `new FakeProvider()`, and a job (`RestorationJob`) carries nothing a test controls.
- **Rate limits are shared by every visitor in e2e.** Visitors are keyed by `x-vercel-forwarded-for`, which is absent locally, so every test shares the `"unknown"` bucket of 10 restorations per hour. The suite as a whole would hit the limit.
- **What the installed packages offer** (read in `node_modules`):
  - `@vercel/blob` reads `NEXT_PUBLIC_VERCEL_BLOB_API_URL` (`getApiUrlOverride`, `chunk-VIBDXTF6.js:257`) and sends a single-part upload as `PUT <apiUrl>/?pathname=<pathname>` with the file as the body. It expects a JSON put result back (`toPutBlobResult`).
  - `handleUpload` makes the client token locally from `BLOB_READ_WRITE_TOKEN`, so a fake token works offline.
  - PGlite (`@electric-sql/pglite`) is already a dev dependency, used by `setupTestDb()`.
- **No new dependency.** The work adds test-only env vars and touches `next.config.ts`.

## Approach

### 1. A test-only database: PGlite in the dev server

- When `DATABASE_DRIVER=pglite`, the app uses one in-memory PGlite database per server process, with every committed migration applied. That's the same setup as `setupTestDb()`.
- `src/instrumentation.ts` creates it and runs the migrations in `register()`, which Next awaits before serving any request. The instance is kept on `globalThis`, because Next can load a module more than once in dev.
- `getDb()` returns that instance when the driver is `pglite`. It throws if the database isn't ready, instead of falling back to Neon.
- **Guarded so it can't run in production:** PGlite is refused when `NODE_ENV === "production"` or `VERCEL` is set, and the server fails to start instead. PGlite is imported dynamically behind that check, and listed in `serverExternalPackages` so Next doesn't bundle its WebAssembly.
- **Why not a Postgres container in CI:** the neon-http driver can't talk to it without a third-party Neon HTTP proxy image, and the e2e tests would then also need Docker locally. PGlite needs neither, and the unit tests already use it.

### 2. A test-only upload target: a fake Blob API route

- `PUT /api/test/blob` takes the request the real Blob client sends:
  - it checks the client token's shape and `pathname`;
  - it stores the bytes in the server's `FakeImageStore` at that pathname;
  - it returns the put result the client expects.

  `POST /api/photos` then finds the upload with `store.stat(pathname)`, exactly as it does in production.

- The e2e server sets `NEXT_PUBLIC_VERCEL_BLOB_API_URL=http://localhost:3100/api/test/blob` and a fake `BLOB_READ_WRITE_TOKEN`. **`photo-uploader.tsx` doesn't change**, so the real client, token route, and finalize route all run.
- **Guarded:** the route returns 404 unless `IMAGE_STORE=fake`, `NODE_ENV` isn't `production`, and `VERCEL` is unset. A test covers each case.
- **Bytes do pass through a function here,** which decision 3 forbids. It's only on this test route, which can't run on Vercel. CLAUDE.md decision 3 gets a sentence saying so.

### 3. Provider failure, in a real but test-only way

- `RESTORATION_PROVIDER=fake` keeps working as it does now. A new `FAKE_PROVIDER_FAIL_EVERY_FIRST=1` makes the fake fail each photo's **first** restoration, and only that one, so a retry succeeds.
- The fake stays stateless (decision 2). The rule depends only on the job, which gains `attempt` (which restoration of this photo it is, counting from 1). `startRestoration` already knows the photo, and counting its earlier rows is one query.
- **Alternative, if you prefer no app change:** Playwright intercepts the first poll and returns a failed view. That only tests the UI, not the server's failure path, so I recommend the env var.
- **Because the switch is server-wide,** the provider-failure test runs on its own second web server (port 3101) with the flag set. All other tests use port 3100 without it. This is a second Playwright project, `mobile-375-provider-fails`, which only matches `provider-failure.spec.ts`.

### 4. Rate limits per test

- Each test sets its own `x-vercel-forwarded-for` (a random documentation IP) through `extraHTTPHeaders`. Tests then never share a bucket, and the rate-limit test can use all 10.
- In the rate-limit test, one photo is uploaded through the UI. Ten restorations are started through `page.request` with the same cookies. The eleventh, from the UI, must show the rate-limit message.

### 5. The specs (`e2e/`)

Each spec runs at 375 px and runs axe (WCAG 2 A/AA, color contrast included) at each new screen. A shared `e2e/support.ts` holds:

- `expectNoAxeViolations(page)`;
- `samplePhoto()`, a small JPEG made with `sharp` in memory, so no binary fixtures are committed and no real photos are used;
- `uniqueIp()`;
- `signUp(page)`.

- **`restore-flow.spec.ts`** (criterion 1): pick the photo, see the preview, Restore, see progress, then the comparison. It moves the slider, switches to side-by-side, zooms in, then uses Download PNG and Download JPEG. Each download's file name ends in `-restored.png` or `-restored.jpg`, and the bytes are that format.
- **`account-history.spec.ts`** (criterion 2): sign up, upload and restore, open My photos and see the entry, open it, log out, log in, and see it again. Then delete it with the confirm step and see the empty state. **The delete steps need #17,** so they're added once PR #52 is merged.
- **`upload-errors.spec.ts`** (criterion 3): a GIF and an 11 MB file each show their error, and nothing is uploaded (no request reaches `/api/uploads`).
- **`provider-failure.spec.ts`** (criterion 3): the first restore fails and shows its error. Retry reuses the photo (no new upload), and it succeeds.
- **`rate-limit.spec.ts`** (criterion 3): as described in section 4.
- `home.spec.ts` stays as it is.

### 6. CI and docs

- `ci.yml`'s e2e job needs no change: the env lives in `playwright.config.ts`. Both web servers start from `webServer: [...]`. The job's 15-minute timeout stays.
- CLAUDE.md:
  - add a sentence under decision 3 for the test-only Blob route;
  - add a sentence under "Testing strategy" for `DATABASE_DRIVER=pglite` and the fake-failure flag.
- `.env.example` gets nothing: these are e2e-only, set in `playwright.config.ts`.

## Files

- New: `src/instrumentation.ts`, and `src/lib/db/test-driver.ts` + `.test.ts` (PGlite create and migrate, plus the production guards)
- Modified: `src/lib/db/client.ts` + a test (driver choice), `src/lib/db/db-env.ts` (`DATABASE_DRIVER`), `next.config.ts` (`serverExternalPackages`)
- New: `src/app/api/test/blob/route.ts`, and `src/lib/storage/fake-blob-api.ts` + `.test.ts` (the guards, the token check, the put result)
- Modified: `src/lib/restoration/fake-provider.ts` + test, `select-provider.ts` + test, `types.ts` (`attempt`), `src/lib/restoration-jobs/start-restoration.ts` + test
- Modified: `playwright.config.ts` (two web servers and projects, env), `src/test/ci-config.test.ts` (the new config)
- New: `e2e/support.ts`, `e2e/restore-flow.spec.ts`, `e2e/account-history.spec.ts`, `e2e/upload-errors.spec.ts`, `e2e/provider-failure.spec.ts`, `e2e/rate-limit.spec.ts`
- Modified: `CLAUDE.md`

## Interfaces

```ts
// src/lib/db/db-env.ts
DATABASE_DRIVER: z.enum(["neon", "pglite"]).default("neon")

// src/lib/db/test-driver.ts
export function assertTestDriverAllowed(env: Record<string, string | undefined>): void; // throws in production or on Vercel
export function startTestDatabase(): Promise<DbClient>; // PGlite + migrations, kept on globalThis
export function testDatabase(): DbClient; // throws if not started

// src/lib/db/client.ts
export function getDb(): DbClient; // neon by default; the PGlite instance when DATABASE_DRIVER=pglite

// src/lib/storage/fake-blob-api.ts
export function fakeBlobApiEnabled(env: Record<string, string | undefined>): boolean;
export function handleFakeBlobPut(request: Request, store: FakeImageStore): Promise<Response>;

// src/lib/restoration/types.ts
export type RestorationJob = { restorationId: string; imageUrl: string; steps: RestorationStep[]; attempt: number };

// src/lib/restoration/fake-provider.ts
new FakeProvider({ processingMs?, fail?, failFirstAttempt? })
```

## Review focus

Most likely failure first. Each one gets a test in the task that owns the code.

1. **A test-only path reaching production:**
   - `DATABASE_DRIVER=pglite` with `NODE_ENV=production`, or with `VERCEL=1`, refuses to start;
   - `/api/test/blob` returns 404 unless `IMAGE_STORE=fake`, it isn't production, and `VERCEL` is unset;
   - the route is never 200 under `next build && next start`.
2. **The fake Blob API drifting from the real client:**
   - the route must accept exactly what `@vercel/blob` 2.9 sends, and the upload must produce a photo;
   - it must refuse a pathname outside `originals/`, a missing token, and a body over 10 MB.
3. **Tests interfering with each other:**
   - rate-limit buckets are per test (unique IP);
   - the in-memory database and store are shared, so every assertion is about the test's own user or photo, never "the only row";
   - `fullyParallel` stays on.
4. **Flakiness:**
   - waits use web-first assertions with explicit timeouts sized to the fake's 3-second job, and never `waitForTimeout`;
   - downloads are awaited with `page.waitForEvent("download")`;
   - CI keeps 1 retry, but a test that needs it is treated as broken, not passing.
5. **Retry really reuses the photo:** the provider-failure test asserts that no second request reaches `/api/uploads` or `/api/photos`, and that the retry's restoration belongs to the same photo.

## Out of scope

- **Testing against a deployed preview:** the tests run against the dev server with fakes, as CLAUDE.md says.
- **Login rate limit and session expiry in e2e:** both are covered by unit tests, and #20's rate-limit criterion is the restoration limit (FR-2).
- **Drag and drop, and the mobile camera:** Playwright can't drive a camera. Drag and drop is covered by `photo-uploader.test.tsx`. These tests use the file picker.
- **Visual regression screenshots:** not asked for.

## Commit sequence

0. `docs(e2e): add plan for the core-flow e2e tests (#20)`
1. 🔴 `test(db): add failing tests for the test-only PGlite driver and its guards (#20)` → 🟢 `feat(db): run the dev server on in-memory PGlite when DATABASE_DRIVER=pglite (#20)`
2. 🔴 `test(storage): add failing tests for the test-only fake Blob API (#20)` → 🟢 `feat(storage): add a fake Blob upload route for e2e, off outside fake mode (#20)`
3. 🔴 `test(restoration): add failing tests for failing a photo's first fake restoration (#20)` → 🟢 `feat(restoration): let the fake provider fail each photo's first attempt (#20)`
4. 🔴 `test(ci): require two e2e servers and the e2e env in the Playwright config (#20)` → 🟢 `test(e2e): add restore, history, upload-error, provider-failure, and rate-limit flows (#20)`. For the specs, "red" means each spec was first seen failing against a deliberately broken build (a changed label, or the route turned off). That's recorded in the commit message, because e2e specs can't be committed failing without breaking CI.
5. 🔴/🟢 `test(e2e): delete a restoration from My photos (#20)`, **after PR #52 merges**, rebased onto `main`.
6. 🔵 `refactor(...)` only if worthwhile, then `docs(claude): document the e2e test drivers (#20)`.

**Step 1 starts with a spike.** It checks that PGlite loads inside `next dev` with `serverExternalPackages`, and that `NEXT_PUBLIC_VERCEL_BLOB_API_URL` reaches the browser copy of `@vercel/blob`. If either fails, I stop and update this plan before going on.

Each green commit passes `npm run lint && npm run format:check && npm run typecheck && npm test`. From step 4 on, it also passes `npm run test:e2e`, and `npm run build` after steps 1, 2 and 4.

## Changes during implementation

- **Both spikes passed.** `NEXT_PUBLIC_VERCEL_BLOB_API_URL` is inlined into the browser copy of `@vercel/blob`, and PGlite runs inside `next dev`. The Node-only import has to sit behind a literal `process.env.NEXT_RUNTIME === "nodejs"` check in `src/instrumentation.ts`, because Next also builds that file for the edge runtime.
- **The fake store must live on `globalThis`.** `next dev` bundles each route on its own, so the upload route and `POST /api/photos` had separate fake stores until this was fixed (its own red and green commits).
- **The fake Blob contract test runs over HTTP.** In Node, `@vercel/blob` sends with `undici`, not `globalThis.fetch`, so a fetch stub never ran.
- **The second dev server needs its own `distDir`** (`NEXT_DIST_DIR`), because two dev servers can't share `.next`:
  - `tsconfig.json` lists its types folder, because otherwise `next dev` rewrites the file;
  - ESLint ignores the folder.
- **axe waits for a non-empty page title,** because one run in 30 checked a page in the middle of a client-side navigation.
- **Delete was added after PR #52 merged.** `main` was merged into this branch, not rebased, because the branch was already pushed and the project doesn't allow force-pushing.
  - The step in `account-history.spec.ts` checks the confirm step (asking doesn't delete), the empty state, focus and the announcement, axe, and that both image routes return 404 afterwards.
  - A delete route that returns 404 without deleting makes it fail.
