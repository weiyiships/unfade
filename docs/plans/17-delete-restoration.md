# Plan: #17 Delete a restoration and its stored images

## Context

From PRD FR-6: "Users can delete a restoration, which removes both the original and restored images from storage." The CLAUDE.md Do's say the same: "Do delete both the original and the restored Blob when a restoration or photo is deleted."

**#17 acceptance criteria** (word for word)

1. User can delete a restoration from "My photos" after confirming
2. Deleting removes both the original and restored images from Blob storage and the database rows
3. Users can delete only their own restorations

**Explore findings** (`main` @ `aacec49`)

- **Not started:** no PR, delete route, DB function, or delete button exists.
- **No prerequisite is missing:**
  - "My photos" (#16) lists one entry per succeeded restoration (`listUserRestorations`), each linking to `/restorations/<id>`.
  - `ImageStore.delete(storedUrls)` (#18) exists in the Blob and fake stores, and an image that's already gone counts as deleted.
  - `restorations.photo_id` has `ON DELETE CASCADE`.
  - Ownership is checked in the query (`ownedBy` in `src/lib/db/ownership.ts`).
  - The #18 cron deletes blobs older than 24 hours under `originals/` and `results/` that no row points to. That covers account users' blobs too.
- **One photo can have several restorations** (retry, "Restore again with different options"), and each succeeded one is its own "My photos" entry. Deleting the original whenever one entry is deleted would break the photo's other entries.
- **Cookies are `SameSite=Lax`**, so a cross-site `DELETE` from `fetch` doesn't carry them. No CSRF token is needed.
- **No new dependency, service, or env var.**

## Approach

**What one delete removes** (criterion 2):

- The restoration row and its result blob, always.
- The photo row and the original blob, **only when no other restoration of that photo is still `queued`, `processing`, or `succeeded`**. Its failed restorations have no result, so they just go with the photo by cascade.
- So deleting the photo's only entry removes everything, and deleting one of several keeps the original the others still show. When the last of them is deleted, the original goes with it.

**Order: rows first, then blobs.** This is the opposite of the cron's order, on purpose:

- If deleting the blobs fails after the rows are gone, nothing points to the blobs. The #18 cron deletes them within about 48 hours, and the user never sees a broken entry.
- Blobs first would leave a listed entry whose images 404 when the delete fails halfway.
- A blob-delete failure still returns 500 and logs it, so the user can tell it didn't finish. A retry gets 404, because the row is already gone, and the client treats 404 as already deleted.

**Two deletes at once can't strand a photo.** The photo delete is one conditional statement, `DELETE FROM photos WHERE id = $1 AND NOT EXISTS (a live restoration of it) RETURNING original_url`. Each statement commits on its own (neon-http has no interactive transactions). Whichever request deletes its restoration second then sees no live one left and removes the photo.

**Running jobs:** if a poll is copying a result just as its row is deleted, `finishRestoration` updates nothing and the copied blob has no row. The #18 cron removes it, as its plan already notes.

**Layers:**

- **Domain:** none. "Live" is just status ≠ `failed`, a query condition that reuses `RESTORATION_STATUSES`.
- **DB** (new `src/lib/db/delete-restoration.ts`):
  - `deleteOwnedRestoration(db, restorationId, owner)` deletes the row only if `owner` owns its photo (the same `ownedBy` condition, so it's exported from `ownership.ts`).
  - It returns the stored URLs to delete, or null for a missing or someone else's row.
- **Job** (new `src/lib/restoration-jobs/delete-restoration.ts`): `deleteRestoration({ db, store, owner, restorationId })` calls the DB function, then `store.delete(urls)`, and returns `{ ok: true } | { ok: false, code: "not_found" }`.
- **Route:** `DELETE /api/restorations/:id` in the existing `src/app/api/restorations/[id]/route.ts`, handled by `deleteRestorationRoute` in `restoration-routes.ts`.
  - A bad uuid, no session, or not found all give the same 404.
  - Success is **204** with `Cache-Control: no-store`.
  - Faults call `logError("restorations.delete", error)` and return 500.
  - Visitors can call it for their own rows too, because ownership is generic. The button is only on account pages.
- **UI** (criterion 1), a new client component `src/components/delete-restoration-button.tsx`:
  - It starts as a "Delete" button. Pressing it shows "Delete this photo? This removes the original and restored images." with **Delete** and **Cancel** buttons, and focus moves to Cancel. It's inline, not `window.confirm`, so it's styled, testable, and works with screen readers.
  - Confirming sends `DELETE`. On 204 or 404 it calls `onDeleted`, or `router.refresh()` by default.
  - Any other status shows an error in `role="alert"` and leaves the entry, so the user can try again.
  - The buttons are disabled while the request runs, and every button is at least 44 px tall.
- **"My photos":** each `<li>` now holds the existing link and the delete control beside it. A button inside the link isn't valid HTML.
- **The restoration page** (`/restorations/:id`) gets the same control for account users. After deleting, it goes to `/my-photos`. This adds a second place to delete from; tell me if you'd rather keep it to "My photos" only.
- **CLAUDE.md:** add a line to decision 7 saying what a delete removes, and that rows go before blobs because the cron collects stranded blobs. `LogEvent` gains `"restorations.delete"`.

## Files

- New: `src/lib/db/delete-restoration.ts` + `.test.ts` (PGlite)
- Modified: `src/lib/db/ownership.ts`, which exports `ownedBy`
- New: `src/lib/restoration-jobs/delete-restoration.ts` + `.test.ts`
- Modified: `src/lib/restoration-jobs/restoration-routes.ts` + `.test.ts`, and `src/app/api/restorations/[id]/route.ts` (`export const DELETE`)
- Modified: `src/lib/log.ts`, which gains the event
- New: `src/components/delete-restoration-button.tsx` + `.test.tsx` (with axe)
- Modified: `src/app/my-photos/page.tsx` + `page.test.tsx`, and `src/app/restorations/[id]/page.tsx`
- Modified: `CLAUDE.md` (decision 7)

## Interfaces

```ts
// src/lib/db/ownership.ts
export function ownedBy(owner: Owner): SQL; // now exported

// src/lib/db/delete-restoration.ts
export type DeletedRestoration = {
  /** The result blob (if any) and, when the photo went too, its original. */
  storedUrls: string[];
  photoDeleted: boolean;
};
export function deleteOwnedRestoration(
  db: DbClient,
  restorationId: string,
  owner: Owner,
): Promise<DeletedRestoration | null>;

// src/lib/restoration-jobs/delete-restoration.ts
export function deleteRestoration(input: {
  db: DbClient;
  store: ImageStore;
  owner: Owner;
  restorationId: string;
}): Promise<{ ok: true } | { ok: false; code: "not_found" }>;

// src/lib/restoration-jobs/restoration-routes.ts
export function deleteRestorationRoute(
  request: NextRequest,
  context: RouteContext,
): Promise<Response>;

// src/components/delete-restoration-button.tsx
export function DeleteRestorationButton(props: {
  restorationId: string;
  /** Defaults to router.refresh(). */
  onDeleted?: () => void;
}): JSX.Element;
```

## Review focus

Most likely failure first. Each one gets a test in the task that owns the code.

1. **Someone else's restoration** (criterion 3): another user's id, a visitor's id deleted by a user and the reverse, and a missing id all give 404, delete no row, and delete no blob.
2. **A photo with several restorations:** deleting one keeps the photo, the original blob, and the other entry. Deleting the last one removes the photo and its original. A photo whose other restorations are all `failed` is removed, and its failed rows cascade. A photo with a `processing` sibling is kept.
3. **Partial failure:** if `store.delete` throws, the rows are already gone, the route returns 500 and logs `restorations.delete`, and a repeat delete returns 404. The button treats 404 as deleted and any 5xx as an error it shows.
4. **Rows and blobs both go** (criterion 2): the result blob and the original are gone from the fake store, and a restoration with no result (failed) deletes without error.
5. **Confirming** (criterion 1): pressing Delete once sends nothing. Cancel goes back without a request. Only the confirm button sends `DELETE`, and it can't be sent twice while one is running.

## Out of scope

- **Deleting a whole photo with all its restorations at once:** the PRD's unit is the restoration, so a photo goes when its last restoration does.
- **Undo, or a soft delete:** the PRD says the delete removes images from storage.
- **Delete buttons for visitors:** visitors have no history (FR-6) and the cron removes their data within a day. The API allows it for their own rows anyway.
- **Rate-limiting deletes:** not asked for, and each delete only touches the caller's own rows.

## Commit sequence

0. `docs(delete): add plan for deleting a restoration (#17)`
1. 🔴 `test(db): add failing tests for deleting an owned restoration and its last photo (#17)` → 🟢 `feat(db): delete an owned restoration and its photo when none is left (#17)`
2. 🔴 `test(restoration): add failing tests for the delete job and DELETE route (#17)` → 🟢 `feat(restoration): add DELETE /api/restorations/:id (#17)`
3. 🔴 `test(ui): add failing tests for the delete button and its confirm step (#17)` → 🟢 `feat(ui): delete a restoration from My photos after confirming (#17)`, which includes the restoration page and CLAUDE.md
4. 🔵 `refactor(...)` only if worthwhile

Each red commit fails for the stated reason before it's committed. Each green commit passes `npm run lint && npm run format:check && npm run typecheck && npm test`, plus `npm run build` in step 3, and a 375 px check of "My photos" in light and dark mode.
