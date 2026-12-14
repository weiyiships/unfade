# Plan: #8 Upload photos directly to private Blob storage

## Context

US-1 (PRD §6): "As a user, I want to upload an old or damaged photograph, so I can restore it directly in my browser." It comes from PRD FR-1, and CLAUDE.md decision 3 (direct-to-Blob uploads, because Vercel Functions reject request bodies over 4.5 MB).

**#8 acceptance criteria** (word for word)

1. User can upload by file picker or drag and drop; on mobile the picker also offers the camera
2. Only JPEG, PNG, and WebP up to 10 MB are accepted; the upload token route enforces type and size server-side
3. Unsupported or oversized files show a clear error and are not uploaded
4. A preview of the uploaded photo is shown before restoration starts
5. Upload works without an account; a `photo` row is created with the file name and dimensions
6. Image bytes never pass through a Vercel Function body

**Explore findings** (`main` @ `52d6b31`, after #9, #11, and #12 merged)

- **Nothing is built for upload yet.** All six criteria are not started. `src/app/page.tsx` is still the create-next-app starter.
- **Ready to reuse:**
  - `validateUpload`, `ALLOWED_UPLOAD_TYPES`, `MAX_UPLOAD_BYTES` (`src/lib/domain/upload-validation.ts`), already meant to be "shared with the Blob client-upload token route"
  - `ensureVisitorSession(request)` → `{ owner, cookie }`, and `ownerColumns(owner)` for inserts (#9)
  - The `ImageStore` interface: `read`, `put`, `providerUrl`. `selectImageStore` throws "not implemented yet (#8)" for `IMAGE_STORE=blob`, the default. `FakeImageStore` covers tests.
  - `/photos/[id]` (#11): shows the original through the owner-checked image route, with the restore panel. The upload flow lands here.
  - RTL + jsdom (`src/test/setup-dom.ts`, from #12)
- **Production restores are broken until this lands.** `start-restoration` and `poll-restoration` already call `store.providerUrl` and `store.put`, so every production restore fails at `selectImageStore` today.
- **Not installed:** `@vercel/blob`. Its API is checked against Vercel's docs (`handleUpload`, `onBeforeGenerateToken` with `allowedContentTypes` / `maximumSizeInBytes` / `tokenPayload`, `get(…, { access: "private" })`, `issueSignedToken` + `presignUrl` for 5-minute private URLs). I'll recheck each against the installed package's types before using it.
- **Not provisioned:** the Vercel project has no Blob store and no `BLOB_*` env vars.
- `photos.original_url` has no unique index.

## Approach

**1. Upload flow (browser → Blob → our finalize route), with no webhook**

1. **Browser:** `validateUpload` runs on the chosen file, so a wrong type or oversized file shows an error and is never sent (criterion 3). It shows a local preview from an object URL (criterion 4) and reads the dimensions from the decoded image.
2. **Browser:** `upload()` from `@vercel/blob/client` sends the file **straight to Blob** at pathname `originals/<random UUID>.<ext>`, with `access: "private"` and `handleUploadUrl: "/api/uploads"`. Only a small JSON token request reaches our function (criterion 6).
3. **`POST /api/uploads` (token route):** `handleUpload` → `onBeforeGenerateToken`:
   - checks the pathname matches `originals/<uuid>.(jpg|png|webp)`
   - returns `allowedContentTypes: ALLOWED_UPLOAD_TYPES`, `maximumSizeInBytes: MAX_UPLOAD_BYTES`, `addRandomSuffix: false`, so Blob itself refuses anything else (criterion 2)
   - calls `ensureVisitorSession` and sets the cookie on the response, so it works without an account (criterion 5)
4. **`POST /api/photos` (finalize):** body `{ pathname, fileName, width, height }`, parsed with Zod.
   - The server reads the blob's metadata (new `ImageStore.stat`) and re-checks type and size with `validateUpload`
   - Inserts the `photo` row with `...ownerColumns(owner)` (criterion 5)
   - Returns `{ id }`, and the browser navigates to `/photos/<id>`
5. **Why not `onUploadCompleted`:** it's a webhook from Blob's servers. It can't reach `localhost` (Vercel's docs suggest ngrok), it may arrive after the browser needs the photo id, and it makes e2e flaky. Finalize is synchronous and testable.

**2. Who can finalize a blob**

- **The random UUID pathname works like a capability:** only the browser that made the upload knows it.
- **A new unique index on `photos.original_url`** means a pathname can become a photo only once. A replay or a second owner gets 409.
- Finalize requires a visitor session. In practice it's the one the token route just set.

**3. `BlobImageStore implements ImageStore`** (`src/lib/storage/blob-image-store.ts`, `import "server-only"`):

- `read`: `get(url, { access: "private" })`, returning null when not found
- `put`: private `put(key, body, { contentType })`
- `stat`: metadata only, returning `{ size, contentType }` or null
- `providerUrl`: a presigned `get` URL valid for 5 minutes, for Replicate only
- Credentials are whatever `@vercel/blob` reads: OIDC on Vercel, or `BLOB_READ_WRITE_TOKEN` locally.
- `selectImageStore` returns it for `IMAGE_STORE=blob`.

**4. UI** (`src/components/photo-uploader.tsx`, `"use client"`):

- A drop zone plus a labelled file input with `accept="image/jpeg,image/png,image/webp"`. On iOS and Android that picker already offers "Take photo". No `capture` attribute, because it would force camera-only (criterion 1).
- States: idle → preview → uploading (progress from `onUploadProgress`) → error with retry
- The home page becomes the uploader. Mobile-first at 375px, using theme tokens.

**Error contract:**

- Token route: anything other than an allowed type or size, or a bad pathname, returns 400 `{ error: { code, message } }` with the `validateUpload` messages.
- Finalize:
  - `400 invalid_upload` for a bad body
  - `404 not_found` when the blob is missing (the same shape as the image routes)
  - `400 unsupported_type` or `file_too_large` from the re-check
  - `409 already_finalized` for a duplicate
  - a generic 500 otherwise
- Nothing logs pathnames, URLs, or file names.

## Files

- New: `src/lib/validation/upload.ts` + `.test.ts`: `uploadPathnameSchema`, `finalizeUploadSchema`
- New: `src/lib/uploads/upload-token.ts` + `.test.ts`: `tokenOptionsFor(pathname)`, the pure decision behind `onBeforeGenerateToken`
- New: `src/lib/uploads/finalize-upload.ts` + `.test.ts`: `finalizeUpload` (PGlite + `FakeImageStore`)
- New: `src/lib/uploads/upload-routes.ts` + `.test.ts`: thin handlers for both routes (cookie set, error mapping), with `handleUpload` stubbed
- New: `src/app/api/uploads/route.ts`, `src/app/api/photos/route.ts`: `export const POST`
- New: `src/lib/storage/blob-image-store.ts` + `.test.ts`: tests mock `@vercel/blob`, and nothing talks to real Blob
- New: `src/components/photo-uploader.tsx` + `.test.tsx`
- Modified: `src/lib/storage/image-store.ts` (add `stat`), `fake-image-store.ts` (implement it), `select-image-store.ts` (return Blob)
- Modified: `src/lib/db/schema.ts` + a generated migration `0008_photos_original_url_unique`
- Modified: `src/app/page.tsx` (the uploader replaces the starter page)
- Modified: `.env.example` (`BLOB_READ_WRITE_TOKEN` for local dev; OIDC on Vercel), `src/test/deploy-config.test.ts` `DEPLOY_ENV_VARS`, `docs/deployment.md` env table
- Modified: `CLAUDE.md` decision 3: name the finalize route, the random-UUID pathname, the unique `original_url`, and "no `onUploadCompleted` webhook"
- Modified: `package.json` / lockfile: `@vercel/blob` (**needs your approval**)

## Interfaces

```ts
// src/lib/storage/image-store.ts (added)
stat(storedUrlOrPathname: string): Promise<{ url: string; size: number; contentType: string } | null>;

// src/lib/validation/upload.ts
export const uploadPathnameSchema: z.ZodType<string>; // /^originals\/<uuid>\.(jpg|png|webp)$/
export const finalizeUploadSchema = z.object({
  pathname: uploadPathnameSchema,
  fileName: z.string().trim().min(1).max(255),
  width: z.number().int().positive().max(20_000),
  height: z.number().int().positive().max(20_000),
});
export type FinalizeUploadInput = z.infer<typeof finalizeUploadSchema>;

// src/lib/uploads/upload-token.ts
export type TokenOptions = { allowedContentTypes: string[]; maximumSizeInBytes: number; addRandomSuffix: false };
export function tokenOptionsFor(pathname: string): { ok: true; options: TokenOptions } | { ok: false; code: string; message: string };

// src/lib/uploads/finalize-upload.ts
export type FinalizeResult =
  | { ok: true; photoId: string }
  | { ok: false; status: 400 | 404 | 409; code: string; message: string };
export async function finalizeUpload(input: { db: DbClient; store: ImageStore; owner: Owner; body: unknown }): Promise<FinalizeResult>;

// src/components/photo-uploader.tsx
export function PhotoUploader(): JSX.Element; // navigates to /photos/<id> on success
```

## Review focus

Most likely failure first. Each item gets a test in the task that owns the code.

1. **Server-side enforcement doesn't trust the browser:**
   - The token route sets `maximumSizeInBytes` / `allowedContentTypes` from the domain constants
   - Finalize re-checks the stored blob's real size and type, so a GIF or an 11 MB file is refused even if the client lied in its own check
2. **Finalize abuse:**
   - pathnames that are traversal-like (`originals/../results/x.png`), outside `originals/`, or not a UUID
   - a pathname that was never uploaded (404)
   - finalizing the same pathname twice (409 from the unique index, checked with `pgErrorCode` = `PG.uniqueViolation`)
   - no session (404, not a new anonymous owner)
3. **Visitor cookie:** the token route sets the `unfade_visitor` cookie on its response, and a returning visitor keeps the same id. The photo's `visitor_session_id` matches the cookie's id.
4. **Hostile file names** in finalize:
   - stored as given (trimmed, at most 255 characters), only ever rendered as text
   - never in a pathname or a log line
   - empty or whitespace-only names are refused
5. **Client errors before upload:** a GIF, a 0-byte file, or a 10 MB + 1 byte file shows the domain message, and `upload()` is never called. An upload or finalize failure shows a retry that reuses the chosen file without asking for it again.

## Out of scope

- **E2E with a fake upload path:** that's #20. The browser's `upload()` talks to Blob directly, so `IMAGE_STORE=fake` can't serve it. #20 will need a test-only upload stand-in; noted for that issue.
- **Checking the reported width and height against the image bytes:** that would need decoding on the server (`sharp`). The dimensions are display-only and bounded by Zod.
- **Deleting orphaned blobs** (uploaded but never finalized): #18's daily cleanup can sweep `originals/` blobs with no photo row.
- **Account uploads:** #15 adds the user owner. `ownerColumns` already handles it.
- **Rate limiting the token route:** that's #19.

## Setup outside the repo (needs your OK)

- **Create a private Blob store** in the LGTM team and connect it to the `unfade` project for Production, Preview, and Development. That sets the `BLOB_*` env vars. Blob has free included usage, and past that it's usage-based, so check the team's plan.
- **Local dev:** `vercel env pull .env.local` afterwards.

## Commit sequence

0. `docs(upload): add plan for direct-to-Blob uploads (#8)`
1. `chore(deps): add @vercel/blob (#8)`: done just before step 7, the first step that imports it. Steps 2–6 don't need it, and the dependency still needs your approval.
2. 🔴 `test(validation): add failing tests for upload pathname and finalize schemas (#8)` → 🟢 `feat(validation): add upload pathname and finalize schemas (#8)`
3. 🔴 `test(upload): add failing tests for upload token options (#8)` → 🟢 `feat(upload): derive Blob token limits from the upload rules (#8)`
4. 🔴 `test(db): add failing test for unique photo original URLs (#8)` → 🟢 `feat(db): make photos.original_url unique (#8)` (via `npm run db:generate`)
5. 🔴 `test(storage): add failing tests for stat in the image store (#8)` → 🟢 `feat(storage): add stat to the image store interface and fake (#8)`
6. 🔴 `test(upload): add failing tests for finalizing an upload into a photo row (#8)` → 🟢 `feat(upload): create the photo row after a direct upload (#8)`
7. 🔴 `test(upload): add failing tests for the token and finalize routes (#8)` → 🟢 `feat(upload): add the upload token and finalize routes (#8)`
8. 🔴 `test(storage): add failing tests for the Vercel Blob image store (#8)` → 🟢 `feat(storage): add the private Vercel Blob image store (#8)`
9. 🔴 `test(ui): add failing tests for the photo uploader (#8)` → 🟢 `feat(ui): add the drag-and-drop photo uploader on the home page (#8)`
10. 🔵 `refactor(...)` only if worthwhile
11. `docs: record the upload flow in CLAUDE.md decision 3 and the Blob env vars (#8)`

Each red commit fails for the stated reason before it's committed. Each green or refactor commit passes `npm run lint && npm run format:check && npm run typecheck && npm test`, plus `npm run db:check` from step 4 and `npm run build` from step 7.

## Then

- `/review`, then push and open a PR with `Closes #8`, the criteria checklist, the setup steps, and migration `0008` flagged for a team member to apply to Neon.
- **Check on the preview:** a real upload of a file over 4.5 MB, to show bytes skip the function, and a restore end to end with Replicate.
