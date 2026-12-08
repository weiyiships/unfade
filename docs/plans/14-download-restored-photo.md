# Plan: #14 Download restored photos as PNG or JPEG

## Context

US-5 (PRD §6): "As a user, I want to download my restored photographs, so I can save and share them with family and friends." It comes from PRD FR-5:

- Users can download the restored image as PNG or JPEG.
- The downloaded file keeps the full restored resolution.
- The file name includes the original name and a "restored" suffix.

**#14 acceptance criteria** (word for word)

1. User can download the restored image as PNG or JPEG
2. The downloaded file keeps the full restored resolution
3. The file name is the original name with a `-restored` suffix
4. Only the image's owner can download it

**Explore findings** (`main` @ `14a1e8b`, after #8, #9, #11, #13, and #45 merged)

- **Nothing is built yet.** No PR mentions #14, and `main` has no download code. All four criteria are not started.
- **Everything this needs exists:**
  - `findOwnedRestoration` (`src/lib/db/ownership.ts`), with the owner check in the SQL `where`; `getRequestOwner`, where a logged-in user wins over the visitor
  - `ImageStore.read`, with Vercel Blob in production and `FakeImageStore` in tests
  - `serveImage` and `imageRouteHandler` (`src/lib/images/`): one identical 404 for every not-visible case, and a generic 500 that's logged through `logError`
  - `photos.file_name`, which holds the original name
- **#13 merged**, so the comparison screen exists: `RestorePanel` shows `CompareImages` once a result is ready. The download buttons go there in this PR.
  - `RestorePanel` keeps only the result's image URL today, and the download route needs the restoration id, so it will keep `{ id, imageUrl }` instead.
- **Logging (CLAUDE.md, #45):** every route 500 must call `logError(event, error)`, and new events are added to `LogEvent`. This adds `downloads.restoration`.
- **`sharp` 0.35.5 is installed** with Next.js. The lockfile has the Linux x64 binaries Vercel needs. Its types have `jpeg()`, `png()`, `flatten()`, `keepIccProfile()`, `metadata()`, and `limitInputPixels`.
- Vercel's private-Blob guide serves files by streaming `get()` through a route handler, the same pattern as the image routes.

## Approach

**Convert on the server with `sharp`, in a new owner-checked route.**

- `GET /api/restorations/[id]/download?format=png|jpeg`. This is a separate route rather than a flag on the image route, because it sends `Content-Disposition: attachment` with a file name and may re-encode.
- **The requested format already matches the stored type:** stream the stored bytes unchanged. No re-encode, so no quality loss and the exact resolution.
- **Otherwise, convert with sharp**, with no resize step, so width and height are unchanged:
  - JPEG: flatten transparency onto white, quality 95, 4:4:4 chroma, keep the ICC profile
  - PNG: default lossless encode, keep the ICC profile
- **Why not convert in the browser with a canvas:** no dependency, but mobile Safari caps canvas size at about 16.7 megapixels. A 4x-upscaled photo goes over that, so criterion 2 would fail on phones, the PRD's main target (375px).

**Layers**

- `src/lib/domain/download-file-name.ts` (pure): builds the download name from `photos.file_name`
- `src/lib/validation/download.ts`: Zod schema for `?format`, shared by the route and the UI links
- `src/lib/images/convert-image.ts`: pass-through or sharp conversion
- `src/lib/images/content-disposition.ts`: an ASCII `filename` fallback plus RFC 5987 `filename*` for non-ASCII names
- `src/lib/images/download-image.ts`: `downloadRestoredImage`, which ties ownership, store, conversion, and headers together. Same 404 contract as `serveImage`.
- `src/app/api/restorations/[id]/download/route.ts`: thin, following the `imageRouteHandler` pattern, with `logError("downloads.restoration", …)` on a 500
- `src/components/download-restored-photo.tsx`: two links ("Download PNG", "Download JPEG") pointing at the route. No JavaScript: the browser follows `Content-Disposition`. Full-width buttons at 375px (`min-h-11`), using theme tokens.
- **`RestorePanel`:** keeps the shown result as `{ id, imageUrl }` and renders `DownloadRestoredPhoto` under `CompareImages`. During a rerun the links keep pointing at the result being shown, so what you download is what you see.

**Error contract**

- An invalid or missing `format` returns 400 `{ error: { code: "invalid_format" } }`. It's checked before ownership, but the answer doesn't depend on the id, so it reveals nothing.
- Every not-visible case returns the 404 from `serveImage`: missing, someone else's, malformed id, no session, not `succeeded`, or stored image gone.
- A decode or encode failure returns a generic 500 that names nothing (no URL, no file name), logged as `downloads.restoration`.

## Files

- New: `src/lib/domain/download-file-name.ts` + `.test.ts`: `restoredFileName`
- New: `src/lib/validation/download.ts` + `.test.ts`: `downloadFormatSchema`, `DOWNLOAD_FORMATS`
- New: `src/lib/images/convert-image.ts` + `.test.ts`: `convertImage`. Test images are generated with sharp inside the tests: a PNG with alpha, a JPEG, and a WebP. No binary fixtures and no real photos.
- New: `src/lib/images/content-disposition.ts` + `.test.ts`: `attachmentDisposition`
- New: `src/lib/images/download-image.ts` + `.test.ts`: `downloadRestoredImage`
- New: `src/app/api/restorations/[id]/download/route.ts` + a route test (500 logged, headers)
- New: `src/components/download-restored-photo.tsx` + `.test.tsx`
- Modified: `src/components/restore-panel.tsx` + `.test.tsx`: keep `{ id, imageUrl }` and show the download links with the comparison
- Modified: `src/lib/log.ts`: add `"downloads.restoration"` to `LogEvent`
- Modified: `src/lib/images/serve-image.ts`: export the shared `notFound()` so both routes return the identical 404 (refactor)
- Modified: `package.json` / `package-lock.json`: `sharp` as a direct dependency (**needs your approval**)
- Modified: `CLAUDE.md` technology stack: "Image conversion: sharp, server-side, for downloads only"

## Interfaces

```ts
// src/lib/validation/download.ts
export const DOWNLOAD_FORMATS = ["png", "jpeg"] as const;
export type DownloadFormat = (typeof DOWNLOAD_FORMATS)[number];
export const downloadFormatSchema = z.enum(DOWNLOAD_FORMATS);
export const downloadQuerySchema = z.object({ format: downloadFormatSchema });

// src/lib/domain/download-file-name.ts
/** "grandma 1952.jpg" + "png" → "grandma 1952-restored.png". Never throws. */
export function restoredFileName(
  originalName: string,
  format: "png" | "jpeg",
): string;

// src/lib/images/content-disposition.ts
/** `attachment; filename="<ascii>"; filename*=UTF-8''<percent-encoded>` */
export function attachmentDisposition(fileName: string): string;

// src/lib/images/convert-image.ts
export type ConvertedImage = {
  body: ReadableStream<Uint8Array>;
  contentType: "image/png" | "image/jpeg";
};
export async function convertImage(
  image: StoredImage,
  format: DownloadFormat,
): Promise<ConvertedImage>;

// src/lib/images/download-image.ts
export async function downloadRestoredImage(input: {
  db: DbClient;
  store: ImageStore;
  owner: Owner | null;
  restorationId: string;
  format: unknown; // raw ?format, parsed here with downloadQuerySchema
}): Promise<Response>;

// src/components/download-restored-photo.tsx
export function DownloadRestoredPhoto(props: {
  restorationId: string;
}): JSX.Element;
```

`.jpeg` downloads use the `.jpg` extension.

## Review focus

Most likely failure first. Each item gets a test in the task that owns the code.

1. **Hostile or odd original names** (`restoredFileName`, `attachmentDisposition`):
   - path parts (`../../etc/passwd.jpg`, `C:\fakepath\a.jpg`)
   - quotes, `;`, or CR/LF that could break or inject a header
   - non-ASCII (`Oma's Hochzeit ü.jpg`, emoji)
   - no extension, only an extension (`.jpg`), double extensions (`scan.final.png`), uppercase extensions (`A.JPEG`)
   - 300-character names, and names that are empty after cleaning (fall back to `photo-restored.png`)
2. **Full resolution survives conversion:** decode the output with `sharp().metadata()` and assert the same width and height for PNG→JPEG, JPEG→PNG, and WebP→either. A same-format download is byte-identical to the stored file.
3. **Transparency to JPEG:** a PNG with alpha becomes JPEG on a white background, not black. Assert the pixel at a transparent spot.
4. **Ownership and probing:**
   - Another visitor's id, another user's id, a missing or malformed id, no session, and a `queued`, `processing`, or `failed` restoration all give the identical 404 body as `serveImage`
   - A bad `format` gives the same 400 whether or not the id is owned
   - The stored URL never appears in headers or body
5. **Corrupt stored image:** bytes sharp can't decode return the generic 500, with no URL or file name, and one `downloads.restoration` log line.
6. **The links match what's shown:** after a rerun succeeds the links point at the new restoration, and during a rerun or after a failed one they still point at the result on screen.

## Out of scope

- **The "My photos" entry:** #16, which reuses `DownloadRestoredPhoto`.
- **Downloading the original photo:** FR-5 covers only the restored image.
- **WebP or other download formats:** FR-5 names PNG and JPEG only.
- **Rate limiting downloads:** #19 covers restoration, login, and (after the #8 follow-up) upload tokens, not downloads.

## Risks to check during review

- **Response size on Vercel:** Vercel lists a 4.5 MB limit on function response bodies, and a full-resolution 4x PNG can be well over that.
  - Vercel's own private-Blob guide streams blobs through a route, and streaming may not be bound by that limit, but I haven't confirmed it. It affects the existing image routes too.
  - Check it on the preview with a restored image over 4.5 MB, if one can be produced.
  - If streaming is capped, the fix is a short-lived, owner-checked Blob download URL, which would need a CLAUDE.md decision change.
- **Memory:** sharp decodes the whole image. A 4x upscale of a large scan can be around 190 megapixels (about 0.75 GB raw), which is under sharp's default 268-megapixel `limitInputPixels` and the 2 GB function default, but close. Same-format downloads skip decoding entirely.

## Commit sequence

0. `docs(download): add plan for restored photo download (#14)`
1. `chore(deps): add sharp as a direct dependency (#14)`
2. 🔴 `test(domain): add failing tests for restored download file names (#14)` → 🟢 `feat(domain): build restored download file names (#14)`
3. 🔴 `test(validation): add failing tests for the download format schema (#14)` → 🟢 `feat(validation): add download format schema (#14)`
4. 🔴 `test(images): add failing tests for PNG and JPEG conversion at full resolution (#14)` → 🟢 `feat(images): convert restored images with sharp (#14)`
5. 🔴 `test(images): add failing tests for the attachment Content-Disposition header (#14)` → 🟢 `feat(images): build attachment Content-Disposition headers (#14)`
6. 🔴 `test(images): add failing tests for owner-only restored downloads (#14)` → 🟢 `feat(images): add owner-only restored image download route (#14)`
7. 🔴 `test(ui): add failing tests for the download links on the comparison screen (#14)` → 🟢 `feat(ui): add PNG and JPEG download links under the comparison (#14)`
8. 🔵 `refactor(images): share the not-found response between image routes (#14)`
9. `docs: record sharp in the CLAUDE.md technology stack (#14)`

Each red commit fails for the stated reason before it's committed. Each green or refactor commit passes `npm run lint && npm run format:check && npm run typecheck && npm test`. Then `npm run build` runs, since `src/app` changes.

## Then

- **Browser check at 375px**, light and dark, with axe: the links' focus, their size, and an actual file download with the right name.
- `/review`, then push `feat/14-download-restored-photo` and open a PR with `Closes #14`, the criteria checklist, the risks above, and the AI disclosure section.
