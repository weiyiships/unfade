# Unfade

Unfade restores old photos in the browser. Upload a faded, blurry, or scratched photo, choose what to fix (general repair, faces, colorization, upscaling), compare the original and the restored photo with a slider, and download the result as PNG or JPEG. You don't need an account. With one, your restorations are kept in **My photos**, where you can download or delete them later.

**Live app:** https://unfade.vercel.app

- **What to build and why:** [`docs/PRD.md`](docs/PRD.md) (goals, user stories, acceptance criteria)
- **How it's built** (architecture decisions, conventions, testing rules): [`CLAUDE.md`](CLAUDE.md)
- **Deploying, and the Vercel env vars per environment:** [`docs/deployment.md`](docs/deployment.md)

Built with Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS 4, Postgres (Neon) with Drizzle, Vercel Blob, and `sharp` for PNG/JPEG downloads. Restoration runs behind a provider adapter: the self-hosted open-source restorer (`local-restorer/`) in production, with Replicate as the code default. Tests use Vitest, React Testing Library, and Playwright.

## Architecture

```mermaid
flowchart LR
  browser["Browser<br/>(client components, polling every 2–3 s)"]

  subgraph vercel["Vercel: Next.js app (Node.js runtime)"]
    pages["Server-rendered pages<br/>/photos/:id, /restorations/:id, /my-photos"]
    uploads["POST /api/uploads<br/>client upload token"]
    photos["POST /api/photos<br/>re-check size and type"]
    restore["POST /api/restorations<br/>start a job (rate-limited)"]
    poll["GET /api/restorations/:id<br/>poll under a lease"]
    del["DELETE /api/restorations/:id"]
    history["GET /api/photos/:id/restorations<br/>a photo's finished results"]
    images["GET /api/photos/:id/image<br/>GET /api/restorations/:id/image<br/>owner-checked"]
    download["GET /api/restorations/:id/download<br/>owner-checked, PNG/JPEG via sharp"]
    auth["POST /api/auth/signup, login<br/>JWT cookie (login rate-limited)"]
    logout["POST /api/auth/logout<br/>clears the cookie"]
    cron["GET /api/cron/cleanup-visitors<br/>daily Vercel Cron"]
    adapter{{"RestorationProvider adapter<br/>src/lib/restoration"}}
  end

  blob[("Vercel Blob (private)<br/>originals/, results/")]
  db[("Postgres (Neon)<br/>Drizzle")]

  subgraph providers["Restoration providers"]
    selfhosted["selfhosted: local-restorer/<br/>(production, via Cloudflare tunnel)"]
    replicate["Replicate<br/>(code default)"]
    fake["FakeProvider<br/>(tests, offline mode)"]
  end

  browser -- "1: ask for a token" --> uploads
  browser -- "2: upload bytes directly" --> blob
  browser -- "3: register the photo" --> photos
  browser -- "4: Restore" --> restore
  browser -- "5: poll status" --> poll
  browser --> pages
  browser --> images
  browser --> download
  browser --> history
  browser --> auth
  browser --> logout
  browser --> del

  photos --> blob
  restore -- "presign the original" --> blob
  restore --> adapter
  poll --> adapter
  poll -- "copy result" --> blob
  images --> blob
  download --> blob
  del --> blob
  cron --> blob

  pages & photos & restore & poll & del & history & images & download & auth & cron --> db

  adapter --> selfhosted
  adapter --> replicate
  adapter --> fake
  selfhosted & replicate -- "read the original (5-min presigned URL)" --> blob
```

Image bytes go from the browser straight to Vercel Blob, never through a function body. "Restore" creates a `queued` restoration and starts a provider job, handing the provider a 5-minute presigned URL to the original; the browser polls until the job is `succeeded` or `failed`, and on success the result is copied into our private Blob store, so provider URLs never reach the browser. Image bytes are served only through the image and download routes, which check ownership in the query; the server-rendered pages check ownership before rendering. The daily cron deletes visitor photos and orphaned blobs older than 24 hours. Details and the reasons behind each choice are in [`docs/claude/architecture.md`](docs/claude/architecture.md).

## Local setup

You need **Node.js 22** (see `engines` in `package.json`) and npm.

```bash
git clone https://github.com/weiyiships/unfade.git
cd unfade
npm ci
```

Then pick one of the two setups below. Both use `.env.local`, which git ignores.

### Option A: offline, no accounts needed

This runs the whole app on your machine with stand-ins for every outside service, the same setup the e2e tests use (`playwright.config.ts`):

- an in-memory Postgres (PGlite) with every migration applied;
- an in-memory image store, which the browser uploads to through a local stand-in for Vercel Blob;
- a fake restoration provider that returns a small placeholder image after 3 seconds.

**Everything is lost when the dev server stops,** and restorations are placeholders, not real repairs. It's for trying the flows and working on the app, not for restoring real photos.

Create `.env.local`:

```bash
DATABASE_DRIVER=pglite
RESTORATION_PROVIDER=fake
IMAGE_STORE=fake
# Any value of at least 32 characters. Local only.
SESSION_SECRET=local-only-session-secret-change-me-please
# A made-up token: the local Blob stand-in only checks that uploads were signed with it.
BLOB_READ_WRITE_TOKEN=vercel_blob_rw_local_not-a-real-token
NEXT_PUBLIC_VERCEL_BLOB_API_URL=http://localhost:3000/api/test/blob
```

Then run `npm run dev` and open http://localhost:3000.

- **The port matters.** If you run the dev server on another port, change the port in `NEXT_PUBLIC_VERCEL_BLOB_API_URL` to match. Restart the server after changing it.
- **These stand-ins refuse to run in production.** `DATABASE_DRIVER=pglite` makes the server fail to start when `NODE_ENV=production` or on Vercel, and `/api/test/blob` answers 404 unless `IMAGE_STORE=fake` outside production and Vercel.

### Option B: real services (team members)

This uses the project's real Neon database, Vercel Blob store, and Replicate. It needs access to the Vercel project.

```bash
npx vercel login
npx vercel link            # choose the unfade project
npx vercel env pull .env.local
npm run dev
```

- **Assume your local server uses production data.** All environments share one Blob store, and [`docs/deployment.md`](docs/deployment.md) says they share one database too. Treat anything you upload, sign up, or delete locally as real.
- **Real restorations cost money.** To avoid spending Replicate credits while you work, set `RESTORATION_PROVIDER=fake` in `.env.local`.
- **Migrations don't run on their own.** When a PR adds a migration under `drizzle/`, a team member runs `npm run db:migrate` once against the database. Don't run it without agreeing on it first.

## Environment variables

Every variable the app reads in production is listed, without values, in [`.env.example`](.env.example). Which ones to set in each Vercel environment is in [`docs/deployment.md`](docs/deployment.md#environment-variables). All of them are server-side only; none is sent to the browser.

| Variable                    | What it does                                                                                                                                                                                                                          | Required?                                                |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `DATABASE_URL`              | Postgres connection string for Neon (`postgres://` or `postgresql://`). Set by the Neon integration; `vercel env pull` copies it. Also used by `npm run db:migrate`.                                                                  | Yes, unless `DATABASE_DRIVER=pglite`                     |
| `RESTORATION_PROVIDER`      | Which restoration service new jobs use: `replicate` (the default), `selfhosted` (the open-source restorer in `local-restorer/`), or `fake` (no network, a placeholder result after 3 seconds). `gemini` is planned but not built yet. | No (defaults to `replicate`)                             |
| `REPLICATE_API_TOKEN`       | Replicate API token ([replicate.com/account/api-tokens](https://replicate.com/account/api-tokens)).                                                                                                                                   | Only when the provider is `replicate`                    |
| `SELFHOSTED_RESTORER_URL`   | Base URL of the self-hosted restorer. In production, the Cloudflare tunnel URL that `local-restorer/serve-public.sh` sets on each run.                                                                                                | Only when the provider is `selfhosted`                   |
| `SELFHOSTED_RESTORER_TOKEN` | The restorer's `RESTORER_TOKEN` (`~/.config/unfade/restorer-token` when you use `serve-public.sh`).                                                                                                                                   | Only when the provider is `selfhosted`                   |
| `SESSION_SECRET`            | Signs the visitor cookie and the login cookie, and keys the rate-limit hashes, so changing it logs everyone out and resets every limit. At least 32 characters: `openssl rand -base64 48`. Use a different one per environment.       | Yes                                                      |
| `IMAGE_STORE`               | Where images are stored: `blob` (the default, the private Vercel Blob store) or `fake` (in memory, for tests and offline mode).                                                                                                       | No (defaults to `blob`)                                  |
| `BLOB_READ_WRITE_TOKEN`     | Token for the private Vercel Blob store (`unfade-images`). Set by the store's project connection; `vercel env pull` copies it. It also signs the short-lived tokens the browser uploads with.                                         | Yes (any `vercel_blob_rw_…` value in offline mode)       |
| `CRON_SECRET`               | Protects the daily visitor cleanup (`/api/cron/cleanup-visitors`): Vercel Cron sends it as `Authorization: Bearer <secret>`. Letters and digits only, at least 16: `openssl rand -hex 32`.                                            | Production only. Without it, the cleanup refuses to run. |

Three more variables exist only for offline mode and the e2e tests. They aren't in `.env.example`, and must never be set on Vercel:

| Variable                          | What it does                                                                                                                   |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `DATABASE_DRIVER`                 | `neon` (the default) or `pglite`, an in-memory Postgres that starts empty with every migration applied.                        |
| `NEXT_PUBLIC_VERCEL_BLOB_API_URL` | Sends the browser's uploads to the local Blob stand-in (`<server>/api/test/blob`) instead of Vercel Blob.                      |
| `FAKE_PROVIDER_FAIL_EVERY_FIRST`  | `1` makes the fake provider fail each photo's first restoration, so the retry path can be tested. Used by one e2e server only. |

## npm scripts

| Script                  | What it does                                                                                                     |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `npm run dev`           | Starts the Next.js dev server on http://localhost:3000.                                                          |
| `npm run build`         | Builds for production.                                                                                           |
| `npm run start`         | Serves the production build (run `npm run build` first).                                                         |
| `npm run lint`          | Runs ESLint.                                                                                                     |
| `npm run format`        | Formats every file with Prettier.                                                                                |
| `npm run format:check`  | Checks formatting without changing files (CI runs this).                                                         |
| `npm run typecheck`     | Type-checks with `tsc --noEmit`.                                                                                 |
| `npm test`              | Runs the Vitest unit tests once. They need no env vars or network: database tests use PGlite.                    |
| `npm run test:watch`    | Runs Vitest in watch mode.                                                                                       |
| `npm run test:coverage` | Runs the unit tests with coverage. Fails below 70% of lines; CI runs this.                                       |
| `npm run test:e2e`      | Runs the Playwright tests at 375px with axe checks. Starts two offline dev servers itself (ports 3100 and 3101). |
| `npm run db:generate`   | Generates a new migration in `drizzle/` from `src/lib/db/schema.ts`.                                             |
| `npm run db:migrate`    | Applies migrations to `DATABASE_URL`. Run it only against a database the team agreed on.                         |
| `npm run db:check`      | Fails if `schema.ts` and the migrations in `drizzle/` disagree (CI runs this).                                   |

Before your first `npm run test:e2e`, install the browser once:

```bash
npx playwright install chromium
```

A change is done when `npm run lint && npm run format:check && npm run typecheck && npm test` passes. CI (`.github/workflows/ci.yml`) runs those with coverage, plus `db:check` and the e2e tests, on every pull request.

## Contributing

- Work happens on a branch per issue, named `<type>/<issue>-<description>` (for example `feat/17-delete-restoration`), with Conventional Commits ending in the issue number.
- Every pull request gets a Vercel preview deployment and needs the other partner's approval before it's merged.
- Tests come first, and tests never call a real restoration API. [`CLAUDE.md`](CLAUDE.md) has the full rules.
