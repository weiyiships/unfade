# Plan: #16 Show past restorations on a "My photos" page

## Context

US-6 (PRD §6): "As a user, I want to view my previously restored photos, so I can access my results without repeating the restoration process." It comes from PRD FR-6 (the delete bullet is #17, the 24-hour visitor cleanup is #18).

**#16 acceptance criteria** (word for word)

1. Logged-in users have a "My photos" page listing past restorations, newest first
2. Each entry shows a thumbnail, the options used, and the date
3. Opening an entry shows the comparison view and download button without reprocessing
4. Users see only their own photos; requests for another user's photos are rejected server-side
5. Visitor restorations do not appear in any history

**Explore findings** (`main` @ `14a1e8b`)

- **Not started:** no merged PR mentions #16, and there is no history query, page, or header link.
- **Everything else this needs exists:**
  - `photos.user_id` and the indexes `photos_user_id_created_at_idx` and `restorations_photo_id_created_at_idx` (#5), which already name "FR-6 history". **No schema change or migration.**
  - Login (`unfade_session`) and `getOwnerFromCookies` (#15), which return `{ kind: "user" }` only for a valid login cookie.
  - `findOwnedRestoration` (#9), which checks ownership in the query and gives the same miss for "missing" and "someone else's".
  - The owner-checked image routes `/api/photos/:id/image` and `/api/restorations/:id/image` (#9).
  - `CompareImages` (#13), `OPTION_LABELS` and `PIPELINE_ORDER` (#12), and `parseStoredOptions`, which re-validates `options_json`.
- **Criterion 3 is partly blocked:** the download button is #14 (assigned to Weiyi). There's no PR or branch for it yet. This PR builds the detail page with the comparison, and #14 adds its button there (see Out of scope).
- **Login always sends you to `/`** (`auth-form.tsx`). There's no `next=` return path, so a visitor sent from `/my-photos` to `/login` lands on the home page after logging in.
- **No new dependency.** Next's bundled `sharp` is a transitive dependency. Using it for thumbnails would mean adding it directly (see Approach, thumbnails).

## Approach

**Domain** (`src/lib/domain/restoration-options.ts`): `describeOptions(options)` returns the option labels in pipeline order, e.g. `["General restoration", "Face enhancement", "Upscaling 4×"]`. It's pure, so the history list and the detail page show the same wording, and the order matches what actually ran.

**DB** (new `src/lib/db/history.ts`):

- `listUserRestorations(db, userId)` returns the user's **succeeded** restorations, joined to their photo, filtered on `photos.user_id = userId` in the query, newest first (`restorations.created_at DESC, restorations.id DESC` so ties have a fixed order).
- **It takes a `userId`, not an `Owner`.** A visitor owner can't be passed in, so criterion 5 is enforced by the type as well as the query (`visitor_session_id` rows have `user_id` null and never match).
- **Only `succeeded` rows:** queued, processing, and failed rows have no result to show as a thumbnail or compare. A job that's still running is on its photo page.
- Options are re-checked with `parseStoredOptions`. A row whose stored options are invalid stays in the list with `options: null`, shown as "Options unavailable", and is never dropped silently.
- It returns only what the page shows: `{ id, photoId, options, createdAt, width, height }`. No `result_url`, `original_url`, or `file_name` leaves `src/lib/db`.

**My photos page** (new `src/app/my-photos/page.tsx`, Server Component):

- **Not logged in, or a visitor:** `redirect("/login")`. Visitors have no history (criterion 5).
- **Empty:** "No restored photos yet", with a link to `/` to upload one.
- **Otherwise:** an ordered list. Each entry is one link to `/restorations/<id>`, containing:
  - a thumbnail: a plain `<img>` of `/api/restorations/<id>/image` with `loading="lazy"`, `width` and `height` from the photo (so the layout doesn't jump), `object-cover` in a fixed square
  - the option labels
  - the date, in a `<time dateTime="<ISO>">`
- **Thumbnails are the full restored image, shrunk by CSS.** An upscaled result can be several MB, so a long list loads slowly. Real thumbnails need `sharp` as a direct dependency plus a stored thumbnail or a resizing route. That's a follow-up, not v1 (see Out of scope). `loading="lazy"` keeps this to the images on screen.
- **Date:** `Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" })`. It's rendered on the server, which doesn't know the viewer's time zone, so pinning UTC keeps it deterministic. A restoration made late in the evening in Boston can show the next day's date.
- `robots: noindex`, like `/photos/[id]`.

**Restoration detail page** (new `src/app/restorations/[id]/page.tsx`, Server Component):

- A malformed id, no session, a missing id, or someone else's restoration all give the same `notFound()`, through `findOwnedRestoration` (criterion 4). The page doesn't check `owner.kind`: a visitor may open their own restoration, but nothing lists it.
- **Not `succeeded` yet:** `redirect("/photos/<photoId>")`, where the polling and retry UI already lives.
- **Succeeded:** `CompareImages` with `/api/photos/<photoId>/image` and `/api/restorations/<id>/image`, the option labels, the date, and a link "Restore again with different options" to `/photos/<photoId>`.
- **No reprocessing:** the page only reads. It never calls the provider, `startRestoration`, or the poll route (criterion 3), and a test checks that no restoration row is added or changed.

**Header** (`site-header.tsx`): logged-in users get a "My photos" link before "Log out".

**Layers:** domain (`describeOptions`) → `src/lib/db/history.ts` → Server Components. No new route handler: both pages read the DB directly, as `/photos/[id]` does, and the images still go through the existing owner-checked routes.

## Files

- Modified: `src/lib/domain/restoration-options.ts` + `.test.ts`: `describeOptions`
- New: `src/lib/db/history.ts` + `history.test.ts`: `listUserRestorations`
- New: `src/app/my-photos/page.tsx` + `page.test.tsx`: the history list
- New: `src/app/restorations/[id]/page.tsx` + `page.test.tsx`: one restoration, compared
- New: `src/components/restoration-summary.tsx` (+ test only if it gets logic): the options and date, shared by both pages
- Modified: `src/components/site-header.tsx` + `.test.tsx`: the "My photos" link
- `CLAUDE.md`: unchanged, since no architecture decision moves.

## Interfaces

```ts
// src/lib/domain/restoration-options.ts
export function describeOptions(options: RestorationOptions): string[];
// { restore: true, faces: false, colorize: true, upscale: 4 }
//   → ["General restoration", "Colorization", "Upscaling 4×"]
// upscale: null → no upscaling label; restore: false → no restoration label

// src/lib/db/history.ts
export type HistoryEntry = {
  id: string; // restoration id
  photoId: string;
  options: RestorationOptions | null; // null if options_json fails validation
  createdAt: Date;
  width: number; // of the original photo, for the img box
  height: number;
};
export function listUserRestorations(
  db: DbClient,
  userId: string,
): Promise<HistoryEntry[]>;

// src/components/restoration-summary.tsx (Server Component)
export function RestorationSummary(props: {
  options: RestorationOptions | null;
  createdAt: Date;
}): JSX.Element;
```

## Review focus

Most likely failure first. Each item gets a test in the task that owns the code.

1. **Another user's restorations never show** (criterion 4): user A's list has none of user B's rows; `/restorations/<B's id>` with A's cookie is the same 404 as a random UUID, a malformed id, and no cookie.
2. **Visitor restorations never show** (criterion 5): a visitor's succeeded restoration isn't in any user's list; `/my-photos` with only a visitor cookie redirects to `/login`; a user who also has a visitor cookie sees only their own account rows.
3. **Only finished results, newest first** (criteria 1, 2): queued, processing, and failed rows are left out; two restorations of one photo are both listed; order is by `created_at` with a fixed tie-break.
4. **Nothing private leaks into the HTML:** no stored Blob URL, file name, or provider URL appears in either page. Images use only `/api/...` routes.
5. **No reprocessing** (criterion 3): rendering the detail page leaves the restorations table unchanged, and a restoration that isn't `succeeded` redirects to its photo page instead of showing a comparison. Invalid stored options show "Options unavailable" instead of throwing.

## Out of scope

- **Download button:** #14. Whichever of #14 and #16 merges second puts the button on `/restorations/[id]`, below the comparison. Until then criterion 3 is partly met, and the PR checklist says so.
- **Delete:** #17, which adds its action to these pages.
- **Real thumbnails** (resized server-side): needs `sharp` as a direct dependency and either a stored thumbnail or a resizing route. Worth a follow-up issue if the list gets slow.
- **Pagination:** the list shows every succeeded restoration. At this app's scale (PRD §8) that's fine; paging can come later.
- **Returning to `/my-photos` after login** (`?next=`): needs an allow-listed redirect to avoid an open redirect. A follow-up if wanted.
- **Viewer-local dates:** dates are in UTC (see Approach).
- **e2e "login → history":** #20.

## Commit sequence

0. `docs(history): add plan for the My photos page (#16)`
1. 🔴 `test(domain): add failing tests for describing restoration options (#16)` → 🟢 `feat(domain): describe restoration options in pipeline order (#16)`
2. 🔴 `test(db): add failing tests for listing a user's restorations (#16)` → 🟢 `feat(db): list a user's finished restorations, newest first (#16)`
3. 🔴 `test(ui): add failing tests for the My photos page (#16)` → 🟢 `feat(ui): add the My photos page listing past restorations (#16)`
4. 🔴 `test(ui): add failing tests for the restoration detail page (#16)` → 🟢 `feat(ui): show a past restoration's comparison without reprocessing (#16)`
5. 🔴 `test(ui): add a failing test for the My photos header link (#16)` → 🟢 `feat(ui): link to My photos from the header for logged-in users (#16)`
6. 🔵 `refactor(...)` only if worthwhile

Each red commit fails for the stated reason before it's committed. Each green commit passes `npm run lint && npm run format:check && npm run typecheck && npm test`, plus `npm run build` (steps 3 to 5 change `src/app`).

## Then

- A Playwright MCP check at 375px in light and dark: the list, the empty state, and the detail page.
- `/review`, then push `feat/16-my-photos-history` and open a PR with `Closes #16`, the criteria checklist (criterion 3 marked partial until #14), and the review-focus tests, with Weiyi as reviewer.
