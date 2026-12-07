# Plan: #11 Restore a photo as a background job with status polling

## Context

The "Restore" button has to start a provider job, and the page has to follow it to a result without a refresh. The adapter (#10, merged), the options schema and picker (#12, PR #36) and visitor ownership (#9, PR #38) are all in place now. This branch starts from #9 and merges in #12, so the PR diff includes both until they merge. The first commit after the merge gives #12's test photos an owner and moves its `DbClient` into `src/lib/db/types.ts`.

**Acceptance criteria (issue #11, PRD FR-2, CLAUDE.md decisions 2, 4 and 5)**

1. "Restore" creates a `queued` restoration row and starts the provider job.
2. General restoration is on by default. This comes from #12's schema and picker.
3. The client polls `GET /api/restorations/:id` every 2 to 3 seconds and shows progress without a refresh.
4. Status moves `queued → processing → succeeded | failed` only through `transition()` in `src/lib/domain`.
5. On success, the result is copied into private storage. Provider URLs never reach the client.
6. On failure or timeout, the user sees an error and can retry without uploading again.

From the issue comments:

7. A migration adds `provider_job_id` (saved when the job starts). A row with no id fails through `transition()` instead of throwing. A `provider` column (marked "consider") is included.
8. A short per-job lease (`polling_until`) is claimed before `getStatus`. A request that doesn't get it returns the stored status. A new `providerJobId` is stored and the lease released.
9. A `ProviderError` with `retryable: true` means "still processing". With `retryable: false` the job fails.
10. The provider gets a short-lived URL it can fetch for the private original.
11. The output is copied within 1 hour, because Replicate output URLs expire and need the `Authorization` header.

**Explore findings**

- `transition()` exists, with `failed → queued` allowed for retry. `ProviderError` and `RestorationProvider` (`start`, `getStatus`) exist, and `selectProvider(env)` picks fake or replicate.
- The `restorations` table has no `provider_job_id`, `provider` or lease column.
- **Downloading the output needs the provider:** Replicate output URLs need the API token, and only the adapter has it. So the adapter has to download its own output. That means one new method on `RestorationProvider`.
- **Storage:** #9's `ImageStore` can only `read`. #11 also needs to write a result and get a short-lived URL for a private original. Both go on the interface: the fake implements them, and your teammate's #8 implements them for Vercel Blob.
- **Not built yet:** there's no upload flow or photo page (#8), and no compare slider (#13). #11 adds a photo page at `/photos/[id]` with the picker, a Restore button, progress, errors and retry, and the result image. #8's upload redirects there, and #13 replaces the plain result image with the slider.
- **Rate limiting** (FR-2) is a separate issue (#19), so it's out of scope here.
- No new dependencies, env vars or services.

## Approach

1. **Migration `0007` (generated):** adds three nullable columns to `restorations`:
   - `provider_job_id text`
   - `provider text` (`fake`, `replicate` or `gemini`, saved at start, so jobs started before a switch in #7 are still polled by the same adapter)
   - `polling_until timestamptz` (the lease)
2. **Domain (`src/lib/domain/restoration-status.ts`, pure):**
   - Adds `RESTORATION_TIMEOUT_MS` (10 minutes from `created_at`) and `hasTimedOut(createdAt, now)`.
   - Every status write goes through `transition()`. An illegal move throws and is logged as a bug.
   - Ten minutes leaves room for a four-step Replicate chain with cold starts and stays well inside the 1-hour output expiry.
3. **Provider adapter:**
   - New method `fetchOutput(outputUrl)` returns `{ body: ReadableStream<Uint8Array>; contentType }`.
   - **Replicate:** re-checks the `replicate.delivery` host, sends the token, and accepts only JPEG, PNG or WebP. HTTP errors become `ProviderError`, and 429 or 5xx are retryable.
   - **FakeProvider:** returns a tiny PNG fixture.
   - `selectProviderByName(name, env)` is added beside `selectProvider`.
4. **ImageStore:**
   - New methods: `put(key, body, contentType)` returns a stored URL, and `providerUrl(storedUrl)` returns a short-lived URL the provider can fetch.
   - Result keys are `results/<restorationId>.<ext>`. No file names are used.
   - `FakeImageStore` implements both. #8 adds the Blob versions.
5. **Job service (`src/lib/restoration-jobs/`, server code, no Next.js):**
   - **`startRestoration({db, store, provider, providerName, owner, photoId, options})`**
     - Looks up the photo with `findOwnedPhoto`. A miss returns `not_found`.
     - Inserts a `queued` row with `insertQueuedRestoration`.
     - Calls `provider.start` with `orderOptions` steps and `store.providerUrl(photo.originalUrl)`.
     - On success it saves `provider_job_id` and `provider` and moves to `processing`.
     - Any start error moves the row `queued → failed` with a user-safe message. The row then shows the retry state.
   - **`pollRestoration({db, store, providers, owner, restorationId, now})`**
     - Looks up the row with `findOwnedRestoration`. A miss returns `not_found`.
     - A terminal row (succeeded or failed) is returned as it is.
     - A row with no provider job id, or one past the timeout, moves to `failed`.
     - Otherwise it claims the lease: `UPDATE … SET polling_until = now() + 60s WHERE id = $1 AND status = 'processing' AND (polling_until IS NULL OR polling_until < now()) RETURNING`. If the update returns no row, it returns the stored status.
     - It then calls `getStatus`:
       - `processing` with a new id: store the id.
       - `succeeded`: `fetchOutput`, then `store.put`, then save `result_url` and `completed_at` and move to `succeeded`.
       - `failed`: move to `failed` with a user-safe message.
       - Retryable `ProviderError`: no change.
       - Non-retryable `ProviderError`: `failed`.
     - Every finishing write also clears `polling_until`, and has `WHERE status = 'processing'` so a stale request can't overwrite a newer result.
   - Provider error text is never shown to users. Messages come from a fixed set ("The restoration service had a problem. Try again.", "The restoration took too long. Try again.").
   - The view returned to routes is `{ id, status, error, resultImageUrl }`. `resultImageUrl` is our `/api/restorations/:id/image` route, never a stored or provider URL.
6. **Routes (thin, Node runtime):**
   - `POST /api/restorations`:
     - Body `{ photoId, options }` is validated with Zod. Invalid input returns 400 `invalid_request`, and no owner or a photo that isn't owned returns 404.
     - Returns 201 with the view, which may already be `failed`.
     - It doesn't create a visitor session: only an upload (#8) does that.
   - `GET /api/restorations/:id`: returns 200 with the view, or the uniform 404. Sends `Cache-Control: no-store`.
7. **Client:**
   - `useRestorationJob()` posts, then polls every 2.5 seconds until a terminal status. Polling stops on unmount. A network error or 5xx keeps polling; a 404 stops it with an error.
   - `RestorePanel` (`"use client"`) has the picker and a Restore button, disabled while a job runs.
   - It shows progress with `role="status"` and `aria-live`, and an error with a "Try again" button that posts the same options for the same photo.
   - On success it shows the result image.
   - **Retry:** a new restoration row for the same photo. The old failed row stays as a record. `failed → queued` is left unused because a fresh row has no stale provider id, lease or timeout.
8. **Page `src/app/photos/[id]/page.tsx` (Server Component):**
   - Reads the owner from `cookies()`, through a new `getOwnerFromCookies` in `request-owner.ts`. A photo that isn't owned calls `notFound()`.
   - Renders the original through `/api/photos/:id/image`, and `RestorePanel` below it. Mobile-first at 375px using theme tokens.

## Files

- `drizzle/0007_*.sql` and `meta` (generated). `src/lib/db/schema.ts` (modified).
- `src/lib/domain/restoration-status.ts` and its test (modified): timeout.
- `src/lib/restoration/types.ts`, `replicate-provider.ts`, `fake-provider.ts`, `select-provider.ts`, plus tests and a PNG fixture (modified): `fetchOutput` and `selectProviderByName`.
- `src/lib/storage/image-store.ts`, `fake-image-store.ts`, and the test (modified): `put` and `providerUrl`.
- `src/lib/restoration-jobs/start-restoration.ts`, `poll-restoration.ts`, `restoration-view.ts`, `user-messages.ts`, plus tests (new).
- `src/lib/db/restorations.ts` and its test (modified): `saveProviderJob`, `claimPollLease`, `finishRestoration` and `updateProviderJobId`.
- `src/lib/validation/start-restoration.ts` (new): the POST body schema.
- `src/app/api/restorations/route.ts` and `src/app/api/restorations/[id]/route.ts`, with route tests (new).
- `src/lib/session/request-owner.ts` and its test (modified): `getOwnerFromCookies`.
- `src/components/restore-panel.tsx`, `src/components/use-restoration-job.ts`, with tests (new).
- `src/app/photos/[id]/page.tsx` (new).

## Interfaces

```ts
// src/lib/restoration/types.ts (added)
export type ProviderOutput = {
  body: ReadableStream<Uint8Array>;
  contentType: string;
};
interface RestorationProvider {
  // existing start, getStatus
  fetchOutput(outputUrl: string): Promise<ProviderOutput>; // may throw ProviderError
}

// src/lib/storage/image-store.ts (added)
interface ImageStore {
  // existing read
  put(
    key: string,
    body: ReadableStream<Uint8Array>,
    contentType: string,
  ): Promise<string>;
  providerUrl(storedUrl: string): Promise<string>; // short-lived, fetchable by the provider
}

// src/lib/restoration-jobs/restoration-view.ts
export type RestorationView = {
  id: string;
  status: RestorationStatus;
  error: string | null; // user-safe message
  resultImageUrl: string | null; // "/api/restorations/<id>/image" once succeeded
};
export type JobResult =
  { ok: true; restoration: RestorationView } | { ok: false; code: "not_found" };
```

## Review focus

1. **Two polls at once call `getStatus` at most once.** _Test: poll-restoration "only the lease holder calls the provider" (two concurrent polls on PGlite, provider call count is 1)._
2. **A stale request can't overwrite a finished row.** Finishing writes check `status = 'processing'`. _Test: "doesn't overwrite a row that already succeeded"._
3. **No provider or stored URL reaches the client,** and provider error text isn't shown. _Tests: route "never returns provider or stored URLs", poll "replaces provider error text with a user-safe message"._
4. **Retryable errors keep the job, non-retryable errors fail it, and the timeout fails it.** _Tests: poll "keeps processing on a retryable error", "fails on a non-retryable error", "fails a job past the timeout", "fails a row with no provider job id"._
5. **Ownership:** another owner's restoration or photo gives the same 404 on POST and GET. _Test: routes "404s another visitor's photo and restoration"._
6. **The output is downloaded with the token, and only from Replicate's host.** _Tests: replicate-provider "fetchOutput sends the token", "refuses a non-replicate host"._
7. **Retry reuses the photo** (a new row for the same `photo_id`, with no new upload). _Test: restore-panel "Try again starts a new restoration for the same photo"._

## Risks and open questions

- **`providerUrl` for private Vercel Blob is #8's job,** and I haven't checked which mechanism Vercel Blob offers for a time-limited URL to a private file. If it has none, #8 can serve the original through a route with a signed, short-lived token instead. #11 only depends on the interface.
- **Vercel Function response size:** I'm not sure whether Vercel's 4.5 MB payload limit also applies to streamed response bodies. It affects #9's image routes and the result route, since upscaled images can be bigger. Worth checking against the Vercel docs before #6 deploys; it's not fixed here.
- **Lost POST:** if Replicate accepts a chained-step POST but the response is lost, the next poll starts that step again. The issue accepts this risk.
- **Orphaned blob:** if the lease expires during a slow copy and a second request also copies, only one row update wins and the other blob is orphaned. With a 60-second lease this is rare. #17 or #18 cleanup can sweep these up later.

## Out of scope

- Rate limiting (#19), compare slider (#13), download (#14), upload and the Blob `ImageStore` (#8), history (#16), e2e tests (#20).

## Commit sequence

1. `docs(restoration): add plan for restore job and polling (#11)`
2. 🔴 `test(db): add failing tests for provider job id, provider, and poll lease columns (#11)`
3. 🟢 `feat(db): add provider_job_id, provider, and polling_until to restorations (#11)`
4. 🔴/🟢 `test(domain)` and `feat(domain)`: restoration timeout (#11)
5. 🔴/🟢 `test(restoration)` and `feat(restoration)`: `fetchOutput` and `selectProviderByName` (#11)
6. 🔴/🟢 `test(storage)` and `feat(storage)`: `put` and `providerUrl` on `ImageStore` (#11)
7. 🔴/🟢 `test(restoration)` and `feat(restoration)`: `startRestoration` (#11)
8. 🔴/🟢 `test(restoration)` and `feat(restoration)`: `pollRestoration` with the lease (#11)
9. 🔴/🟢 `test(api)` and `feat(api)`: POST and GET restoration routes (#11)
10. 🔴/🟢 `test(ui)` and `feat(ui)`: `useRestorationJob` and `RestorePanel` (#11)
11. `feat(ui)`: photo page at `/photos/[id]` (#11)
12. 🔵 `refactor(...)` if worthwhile, plus docs
