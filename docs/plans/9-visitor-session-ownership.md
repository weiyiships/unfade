# Plan: #9 Serve images only to their owner with an anonymous visitor session

## Context

#11 (restore job and polling) needs to know who owns a photo before its routes can create or poll a restoration. You chose to build #9 first, as its own PR, and to stack #11 on it. Your teammate owns the Vercel work (#6 deploy, #8 Blob uploads, #18 cron), so this PR never reads or writes Vercel Blob directly.

**#9 acceptance criteria (PRD US-1, §8 privacy, CLAUDE.md decision 7)**

1. Visitors get a signed, httpOnly anonymous session cookie on first upload
2. Original and restored images are served only through a route that checks ownership (visitor session or logged-in user)
3. Requests for another owner's image return 404
4. Blob URLs and tokens are never sent to the client
5. (Added in the issue comments) `photos` gets a nullable `visitor_session_id`, a check constraint that exactly one of `user_id` and `visitor_session_id` is set, and an index for lookups and for the #18 cleanup cron. The migration is generated with `npm run db:generate`, and a PGlite test asserts that a photo with neither owner is rejected with `PG.CHECK_VIOLATION`.

**Explore findings**

- None of the criteria is started. No merged PR mentions #9.
- **Missing pieces:** there's no session code, `jose` isn't installed, and there are no `src/app/api` routes.
- **Schema:** `photos.user_id` is null for visitors, and no column says which visitor owns a photo.
- **Existing visitor rows:** `scripts/dev-seed.sql` inserts 10,000 visitor photos with `user_id` null. A check constraint added in one step would fail on any database that has visitor rows. (Production has none: Neon isn't deployed yet, #6.)
- **Existing tests:** three test files insert photos with no owner (`photos.test.ts`, `restorations.test.ts`, `restorations-repo.test.ts` on the #12 branch). Under the new constraint they must give a visitor or a user.
- **Prerequisites:**
  - Account login (#15) isn't built. The owner type covers users now. Resolving a logged-in user from the request lands with #15.
  - The upload route (#8) isn't built. This PR provides the session helper that the upload route calls to set the cookie.
  - Reading images from Blob (#8, your teammate) isn't built. The image routes read through an `ImageStore` interface: tests use an in-memory fake, and #8 adds the Vercel Blob version.
- **New dependency (needs approval):** `jose@6` (runtime). It's in the CLAUDE.md stack for JWT cookies. No other new dependencies, services, or paid APIs.
- **New env var:** `SESSION_SECRET` (at least 32 characters), read only in a `server-only` module.

## Approach

1. **Migrations, in three steps so existing visitor rows survive:**
   - `0004` (generated) adds nullable `visitor_session_id uuid` and an index on `(visitor_session_id, created_at)`. The index serves "this visitor's photos" and the #18 cleanup of visitor photos by age.
   - `0005` (`drizzle-kit generate --custom`) backfills `visitor_session_id = gen_random_uuid()` for visitor rows that have none. No cookie holds those ids, so the rows become unreachable, and #18 deletes them after 24 hours like any other visitor photo.
   - `0006` (generated) adds the check `num_nonnulls(user_id, visitor_session_id) = 1`.
   - The generated migrations are never hand-edited. `dev-seed.sql` gets a visitor session per group of photos.
2. **Visitor session (`src/lib/session/`):**
   - The cookie `unfade_visitor` holds an HS256 JWT signed with `SESSION_SECRET`. Its `sub` is a random UUID, `aud` is `unfade:visitor` (so the future #15 login token can't be used here, or the other way round), and it expires after 24 hours.
   - Cookie flags: `httpOnly`, `sameSite: "lax"`, `path: "/"`, `maxAge` of 24 hours, and `secure` in production.
   - `ensureVisitorSession` reuses a valid cookie's visitor id and issues a new token with a fresh 24-hour expiry (sliding). A photo uploaded late in a session then stays reachable for its own 24 hours, matching the cron's per-photo cutoff.
   - An invalid, expired, or tampered token, or a missing one, starts a new visitor.
   - Token code is pure (takes the secret and clock as inputs). Only `session-env.ts` reads `process.env`, behind `server-only`.
3. **Ownership in `src/lib/db/ownership.ts`:**
   - `Owner = { kind: "user"; userId } | { kind: "visitor"; visitorId }`.
   - `findOwnedPhoto` and `findOwnedRestoration` do the owner check inside the SQL `where` clause. A photo that doesn't exist and someone else's photo give the same `null`, so the route can't reveal which ids exist.
   - `ownerColumns(owner)` gives the insert values for #8 and the #12 and #11 code.
4. **Image routes (thin, Node runtime):**
   - Routes: `GET /api/photos/[id]/image` (original) and `GET /api/restorations/[id]/image` (result).
   - Each one: parse the id (a non-UUID is a 404), resolve the owner from the cookie (no session is a 404), run the owned lookup (null is a 404), then `ImageStore.read(storedUrl)` and stream the body.
   - Headers: `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, and a `Content-Type` limited to JPEG, PNG, or WebP.
   - Never a redirect, and never a stored URL in the body or headers.
   - Every not-found and not-owner case returns the same `{ error: { code: "not_found", message } }` body.
5. **`ImageStore` interface (`src/lib/storage/`):**
   - `read(storedUrl)` returns `{ body: ReadableStream<Uint8Array>, contentType } | null`.
   - `FakeImageStore` is in memory, for tests and e2e.
   - `selectImageStore(env)` returns the fake when `IMAGE_STORE=fake` and otherwise throws "Vercel Blob store not implemented yet (#8)". Your teammate's #8 PR adds the Blob version there and nowhere else.

## Files

- `drizzle/0004_*.sql`, `0005_*.sql` (custom backfill), `0006_*.sql`, plus `meta` (generated)
- `src/lib/db/schema.ts` (modified): `visitorSessionId`, index, check constraint
- `src/lib/db/photos.test.ts`, `restorations.test.ts` (modified): photos get an owner; new constraint tests
- `src/lib/db/visitor-backfill.test.ts` (new): applies migrations up to 0004, inserts a legacy visitor row, applies the rest, and checks the row gets an id
- `src/lib/db/ownership.ts` and `ownership.test.ts` (new)
- `src/lib/session/visitor-token.ts` and `.test.ts` (new): pure issue and verify
- `src/lib/session/session-env.ts` and `.test.ts` (new, `server-only`): `SESSION_SECRET`
- `src/lib/session/request-owner.ts` and `.test.ts` (new): `getRequestOwner(request)`, `ensureVisitorSession(request)`, `VISITOR_COOKIE`
- `src/lib/storage/image-store.ts`, `fake-image-store.ts`, `select-image-store.ts`, with tests (new)
- `src/lib/images/serve-image.ts` and `.test.ts` (new): the shared ownership-checked response builder
- `src/app/api/photos/[id]/image/route.ts`, `src/app/api/restorations/[id]/image/route.ts`, with route tests (new)
- `src/lib/validation/ids.ts` (new): `uuidParam`
- `.env.example` (modified): `SESSION_SECRET`, `IMAGE_STORE`
- `scripts/dev-seed.sql` (modified): visitor session ids
- `package.json` and `package-lock.json` (modified): `jose`

## Interfaces

```ts
// src/lib/db/ownership.ts
export type Owner =
  { kind: "user"; userId: string } | { kind: "visitor"; visitorId: string };
export function ownerColumns(owner: Owner): {
  userId: string | null;
  visitorSessionId: string | null;
};
export function findOwnedPhoto(
  db: DbClient,
  photoId: string,
  owner: Owner,
): Promise<Photo | null>;
export function findOwnedRestoration(
  db: DbClient,
  restorationId: string,
  owner: Owner,
): Promise<{ restoration: Restoration; photo: Photo } | null>;

// src/lib/session/visitor-token.ts (pure)
export const VISITOR_SESSION_TTL_SECONDS = 86_400;
export function issueVisitorToken(
  visitorId: string,
  secret: Uint8Array,
  now?: Date,
): Promise<string>;
export function verifyVisitorToken(
  token: string,
  secret: Uint8Array,
  now?: Date,
): Promise<string | null>; // visitorId or null

// src/lib/session/request-owner.ts (server-only)
export const VISITOR_COOKIE = "unfade_visitor";
export function getRequestOwner(request: NextRequest): Promise<Owner | null>;
export function ensureVisitorSession(request: NextRequest): Promise<{
  owner: Owner;
  cookie: { name: string; value: string; options: ResponseCookieOptions };
}>;

// src/lib/storage/image-store.ts
export interface ImageStore {
  read(
    storedUrl: string,
  ): Promise<{ body: ReadableStream<Uint8Array>; contentType: string } | null>;
}

// src/lib/images/serve-image.ts
export function serveImage(input: {
  db: DbClient;
  store: ImageStore;
  owner: Owner | null;
  target: { kind: "photo" | "restoration"; id: string };
}): Promise<Response>;
```

## Review focus

1. **Another owner, a missing row, a bad id, and no session look identical:** all return 404 with the same body, so a visitor can't probe which ids exist. _Test: serve-image "returns the same 404 for another visitor's, missing, and malformed ids"._
2. **Forged, expired, wrong-audience, or `alg: none` tokens are rejected.** A visitor can't claim another visitor's id by editing the cookie. _Tests: visitor-token "rejects a token signed with another secret", "rejects an expired token", "rejects a token with the wrong audience", "rejects an unsigned token"._
3. **No stored URL leaks:** no `Location` header, no URL in the body or headers, and nothing logged. _Test: serve-image "never exposes the stored URL"._
4. **Existing visitor rows survive the constraint migration** through the backfill. _Test: visitor-backfill "gives legacy visitor photos an owner so the check applies"._
5. **The sliding session keeps the visitor id and extends the expiry.** A garbage cookie starts a new visitor instead of throwing. _Tests: request-owner "reuses the visitor id and refreshes the expiry", "starts a new visitor for a tampered cookie"._
6. **A restoration with no result yet (queued or failed) returns 404**, not an empty image. _Test: serve-image "404s a restoration that has no result yet"._

## Out of scope

- **Setting the cookie on upload:** the upload route is #8. That PR calls `ensureVisitorSession` and sets the cookie on its response. Criterion 1 is met by the helper and its tests; wiring it in is part of #8.
- **Logged-in users:** resolving one from the auth cookie is #15, which adds that branch to `getRequestOwner`. Ownership queries already handle `kind: "user"`.
- **The Vercel Blob `ImageStore`:** #8 (your teammate). Until it lands, production image routes answer 500 "not implemented", which can't leak anything.
- **The 24-hour cleanup cron:** #18 (your teammate). The new index supports it.
- **Rate limiting the image routes:** not required by the PRD (FR-2 and FR-7 cover restorations and login).

## Commit sequence

1. `docs(session): add plan for visitor session and image ownership (#9)`
2. 🔴 `test(db): add failing tests for visitor ownership of photos (#9)`: the constraint, the index, and owners on existing test photos
3. 🟢 `feat(db): add visitor_session_id with a backfill and an exactly-one-owner check (#9)`: migrations 0004, 0005 and 0006, plus dev-seed
4. 🔴 `test(db): add failing tests for owner-scoped photo and restoration lookups (#9)`
5. 🟢 `feat(db): add Owner and owner-scoped lookups (#9)`
6. `chore(session): add jose (#9)`
7. 🔴 `test(session): add failing tests for visitor tokens and session env (#9)`
8. 🟢 `feat(session): sign and verify visitor session tokens (#9)`
9. 🔴 `test(session): add failing tests for resolving the request owner (#9)`
10. 🟢 `feat(session): resolve the owner and issue a sliding visitor cookie (#9)`
11. 🔴 `test(images): add failing tests for the image store and serveImage (#9)`
12. 🟢 `feat(images): serve images only to their owner through an ImageStore (#9)`
13. 🔴 `test(images): add failing route tests for photo and restoration images (#9)`
14. 🟢 `feat(images): add owner-checked image routes (#9)`
15. 🔵 `refactor(...)` if worthwhile, plus `.env.example` and docs
