# Plan: #18 Delete visitor photos older than 24 hours with a daily cron job

## Context

From PRD FR-6: "Visitor restorations are not saved to history, and are deleted from storage after 24 hours." CLAUDE.md decision 7 already promises "a daily Vercel Cron job deletes visitor photos older than 24 hours from both Blob and Postgres." The issue adds a second source of leftovers from #8: a browser can upload a blob under `originals/` and then never create its `photo` row (the tab closed, saving failed, or a retry used a new pathname).

**#18 acceptance criteria** (word for word)

1. A daily Vercel Cron job deletes visitor photos and restorations older than 24 hours
2. Both Blob files and database rows are removed
3. Blobs under `originals/` older than 24 hours that no `photos.original_url` points to (uploaded but never saved) are deleted too
4. Account users' photos are never deleted by the job
5. The cron route rejects requests without the cron secret

**Explore findings** (`main` @ `14a1e8b`)

- **Not started:** no PR, cron route, `vercel.json`, or `CRON_SECRET` exists.
- **No prerequisite is missing:**
  - `photos.visitor_session_id` and the `photos_exactly_one_owner` check (#9) mark visitor rows: `user_id IS NULL`.
  - `restorations.photo_id` has `ON DELETE CASCADE`, so deleting a photo deletes its restorations.
  - `photos_user_id_created_at_idx (user_id, created_at)` serves `user_id IS NULL AND created_at < cutoff`. Its comment already names this cleanup.
  - Results are stored at `results/<restorationId>.<ext>` (`poll-restoration.ts`), and originals at `originals/<uuid>.<ext>` (`upload.ts`).
- **`ImageStore` can't delete or list yet.** It has `read`, `put`, `stat`, and `providerUrl`. The installed `@vercel/blob` (2.9) exports `del(urlOrPathname | string[])` and `list({ prefix, cursor, limit })`. `list` returns `{ blobs: [{ url, pathname, uploadedAt, … }], cursor, hasMore }`, with at most 1,000 blobs per page.
- **Vercel Cron, from Vercel's docs (read in this session):**
  - `vercel.json` takes `"crons": [{ "path", "schedule" }]`, with the schedule in UTC.
  - Vercel calls the path with **GET** and sends `Authorization: Bearer <CRON_SECRET>` when `CRON_SECRET` is set.
  - Jobs run **only on production** deployments.
  - The Hobby plan allows **at most once a day**, and the job starts at any minute within the scheduled hour.
  - A failed run is **not retried**, and Vercel says a run can occasionally be missed or delivered twice. So the job must be idempotent: running it again just continues where it stopped.
- **No new dependency.** The work adds a new **env var**, `CRON_SECRET`, which a team member sets in Vercel (Production only).

## Approach

**Domain** (new `src/lib/domain/retention.ts`, pure):

- `VISITOR_RETENTION_MS = 24 h`, and `retentionCutoff(now)` gives `now − 24 h`.
- `staleUnreferenced(blobs, referencedUrls, cutoff)` returns the blobs uploaded before `cutoff` that no row points to. Blobs at or after the cutoff are kept, so an upload still being saved is never touched.

**Storage** (`ImageStore`):

- `delete(storedUrls: string[]): Promise<void>` deletes the listed blobs. In `BlobImageStore` it's `del(urls)`, in chunks of 100. Deleting a URL that's already gone must not fail, so a run that stopped halfway can run again. The SDK (`dist/index.cjs`) just posts the URLs to Vercel's `/delete` API, so whether a missing blob is an error is decided server-side and can't be checked locally. `delete` therefore treats `BlobNotFoundError` as success, and the unit test stubs that case.
- `list(prefix): AsyncIterable<{ url: string; uploadedAt: Date }>` walks every page with the cursor.
- `FakeImageStore` implements both. `seed` gets an optional `uploadedAt`, so tests can make old blobs.

**DB** (new `src/lib/db/visitor-cleanup.ts`):

- `findExpiredVisitorPhotos(db, cutoff, limit)` returns `{ photoId, originalUrl, resultUrls[] }` for photos with `user_id IS NULL AND created_at < cutoff`, oldest first.
- `deleteVisitorPhotos(db, photoIds)` deletes those photos, and the cascade deletes their restorations. **The `WHERE` repeats `user_id IS NULL`,** so even a wrong id list can't delete an account photo (criterion 4).
- `findStoredUrls(db, urls)` returns which of these URLs a `photos.original_url` or `restorations.result_url` still points to.

**Job** (new `src/lib/cleanup/cleanup-visitors.ts`): `cleanupVisitorData({ db, store, now })`:

1. **Expired visitor photos, in batches of 100, at most 1,000 per run:**
   - Delete the batch's blobs first (originals and any results).
   - Then delete the rows.
   - Blobs go first because, if the run stops between the two steps, the rows are still there and the next run finds them again. Deleting rows first could leave blobs that nothing points to.
2. **Leftover blobs:** walk `originals/` and `results/`. Pass those older than the cutoff to `findStoredUrls`, and delete the ones no row points to.
   - **`results/` goes beyond the issue's wording, on purpose.** A poll can copy a result into Blob just as step 1 deletes its restoration row, and that result blob would never be found again. It's the same check, and it keeps the privacy promise for results as well.
   - Account photos' blobs are referenced by their rows, so they're never leftovers.
3. Return the counts: `{ photosDeleted, blobsDeleted, leftoversDeleted, more }`. `more` is true when the per-run limit was hit; the next day's run continues.

**Route** (new `src/app/api/cron/cleanup-visitors/route.ts`, `GET`, thin):

- **Auth** (`src/lib/cron/cron-auth.ts`, `server-only`): `CRON_SECRET` is read with Zod, at least 16 characters.
  - The header must equal `Bearer <secret>`, compared with `timingSafeEqual` on equal-length buffers.
  - A missing or wrong header gets **401** `{ error: { code: "unauthorized" } }`.
  - If `CRON_SECRET` isn't set, the route returns **500** and logs it. A misconfigured server must not run a delete job for anyone who calls it, or skip it silently.
- `Cache-Control: no-store`.
- **Faults:** `logError("cron.cleanup", error)` and a generic 500. Nothing logs URLs or ids.
- `export const maxDuration = 60`. That's well within every plan's limit, and the per-run limits keep the work inside it.

**Config and docs:**

- `vercel.json`: `{ "crons": [{ "path": "/api/cron/cleanup-visitors", "schedule": "0 9 * * *" }] }`. That's 09:00 UTC, early morning in US time zones, once a day, which fits Hobby.
- `CRON_SECRET`:
  - Added to `.env.example` and to `DEPLOY_ENV_VARS` in `deploy-config.test.ts`.
  - Added to the `docs/deployment.md` env table: Production only, letters and digits, `openssl rand -hex 32`.
  - Add a note that crons run only on production.
- `CLAUDE.md` decision 7 gains one sentence: the job also deletes leftover `originals/` and `results/` blobs that no row points to, and the route checks `CRON_SECRET`.
- `LogEvent` gains `"cron.cleanup"`.

**Layers:** domain (cutoff, leftover rule) → `src/lib/db` and `src/lib/storage` → `src/lib/cleanup` (orchestration) → a thin route.

## Files

- New: `src/lib/domain/retention.ts` + `.test.ts`
- Modified: `src/lib/storage/image-store.ts`, `blob-image-store.ts` (+ test), `fake-image-store.ts` (+ `image-store.test.ts` if the shared contract tests live there): `delete` and `list`
- New: `src/lib/db/visitor-cleanup.ts` + `.test.ts`
- New: `src/lib/cleanup/cleanup-visitors.ts` + `.test.ts`
- New: `src/lib/cron/cron-auth.ts` + `.test.ts`
- New: `src/app/api/cron/cleanup-visitors/route.ts`, with route tests in `src/lib/cleanup/cleanup-route.test.ts`, following the `image-routes.test.ts` pattern
- New: `vercel.json`
- Modified: `src/lib/log.ts`, `.env.example`, `src/test/deploy-config.test.ts`, `docs/deployment.md`, `CLAUDE.md`

## Interfaces

```ts
// src/lib/domain/retention.ts
export const VISITOR_RETENTION_MS: number; // 24 * 60 * 60 * 1000
export function retentionCutoff(now: Date): Date;
export function staleUnreferenced<B extends { url: string; uploadedAt: Date }>(
  blobs: readonly B[],
  referencedUrls: ReadonlySet<string>,
  cutoff: Date,
): B[];

// src/lib/storage/image-store.ts (added to ImageStore)
delete(storedUrls: readonly string[]): Promise<void>;
list(prefix: "originals/" | "results/"): AsyncIterable<{ url: string; uploadedAt: Date }>;

// src/lib/db/visitor-cleanup.ts
export type ExpiredVisitorPhoto = { photoId: string; originalUrl: string; resultUrls: string[] };
export function findExpiredVisitorPhotos(db: DbClient, cutoff: Date, limit: number): Promise<ExpiredVisitorPhoto[]>;
export function deleteVisitorPhotos(db: DbClient, photoIds: readonly string[]): Promise<number>;
export function findStoredUrls(db: DbClient, urls: readonly string[]): Promise<Set<string>>;

// src/lib/cleanup/cleanup-visitors.ts
export type CleanupReport = { photosDeleted: number; blobsDeleted: number; leftoversDeleted: number; more: boolean };
export function cleanupVisitorData(deps: { db: DbClient; store: ImageStore; now: Date }): Promise<CleanupReport>;

// src/lib/cron/cron-auth.ts
export type CronAuth = { ok: true } | { ok: false; reason: "unauthorized" | "not_configured" };
export function checkCronAuth(authorization: string | null, env: Record<string, string | undefined>): CronAuth;
```

## Review focus

Most likely failure first. Each item gets a test in the task that owns the code.

1. **Account data is never touched** (criterion 4):
   - an account photo older than 24 h, its restorations, and its blobs survive
   - `deleteVisitorPhotos` called with an account photo's id deletes nothing
   - an account photo's blobs are never treated as leftovers
2. **The 24-hour boundary:** a visitor photo at exactly the cutoff is kept, and one a millisecond older is deleted. A leftover blob uploaded after the cutoff (an upload being saved right now) is kept.
3. **Partial failure and repeat runs:**
   - if deleting blobs throws, the batch's rows are kept for the next run and the route returns 500
   - running the job twice deletes nothing the second time and doesn't throw
   - more than one batch, and the per-run limit (`more: true`)
4. **Auth:** 401 for a missing header, a wrong secret, a different scheme (`Basic …`), or the secret without `Bearer`. 500 when `CRON_SECRET` isn't set. The job must not run in any of these cases.
5. **Rows and blobs both go** (criteria 1 to 3):
   - restorations cascade with the photo
   - result blobs of every restoration are deleted, not just the latest
   - leftover blobs are found across several list pages (the cursor)

## Out of scope

- **Running more than once a day:** Hobby allows only daily runs, so a visitor photo can live from 24 h up to about 48 h. To close that gap without a faster cron, the ownership query could refuse visitor photos older than 24 h. That changes `ownership.ts` and every image route, so it's a follow-up if wanted.
- **Locking against overlapping runs:** one daily run of under a minute, and every step is idempotent (Vercel's own advice), so no lock.
- **Manual delete by users:** #17.
- **Running the job outside production:** Vercel doesn't run crons on previews. It can be called by hand with the secret.

## Commit sequence

0. `docs(cleanup): add plan for the visitor cleanup cron (#18)`
1. 🔴 `test(domain): add failing tests for the retention cutoff and leftover blobs (#18)` → 🟢 `feat(domain): add the 24-hour retention cutoff and leftover rule (#18)`
2. 🔴 `test(storage): add failing tests for listing and deleting stored images (#18)` → 🟢 `feat(storage): list and delete images in the Blob and fake stores (#18)`
3. 🔴 `test(db): add failing tests for finding and deleting expired visitor photos (#18)` → 🟢 `feat(db): find and delete expired visitor photos, never account photos (#18)`
4. 🔴 `test(cleanup): add failing tests for the visitor cleanup job (#18)` → 🟢 `feat(cleanup): delete expired visitor photos and leftover blobs (#18)`
5. 🔴 `test(cron): add failing tests for the cron secret and cleanup route (#18)` → 🟢 `feat(cron): add the daily cleanup route behind CRON_SECRET (#18)`
6. 🔴 `test(deploy): require CRON_SECRET in .env.example (#18)` → 🟢 `chore(deploy): schedule the cleanup cron and document CRON_SECRET (#18)`, with `vercel.json`, the docs, and CLAUDE.md
7. 🔵 `refactor(...)` only if worthwhile

Each red commit fails for the stated reason before it's committed. Each green commit passes `npm run lint && npm run format:check && npm run typecheck && npm test`, plus `npm run build` in steps 5 and 6.

## Then

- `/review`, then push `feat/18-visitor-cleanup-cron` and open a PR with `Closes #18`, the criteria checklist, and the `CRON_SECRET` setup step for whoever has Vercel access, with Weiyi as reviewer.
