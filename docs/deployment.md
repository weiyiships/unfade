# Deployment (Vercel)

Unfade deploys to Vercel through its GitHub integration (#6). `main` deploys to production, and every pull request gets a preview deployment. Nothing in the repo deploys by itself: the steps below happen once, in the Vercel dashboard, and need a team member with access to the Vercel team.

## One-time setup

1. **Import the repo.** Vercel dashboard → Add New → Project → import `weiyiships/unfade`. The framework preset is detected as Next.js; keep the default build command (`npm run build`) and output settings.
2. **Production branch.** Settings → Environments → Production → branch `main` (the default).
3. **Preview deployments.** These are on by default for every branch and pull request once the Vercel GitHub app is installed on the repo. The Vercel bot then comments on each PR with its preview URL, and a `Vercel` check appears next to `CI / check`.
4. **Node.js version.** `package.json` pins `"engines": { "node": "22.x" }` so deployments run the same major version as CI (`.github/workflows/ci.yml`). Vercel reads `engines` and overrides the project setting with it.
5. **Database.** Storage → Neon (Vercel Marketplace) → connect it to the project for Production, Preview, and Development. This sets `DATABASE_URL`. Migrations do not run on deploy: a team member runs `npm run db:migrate` against the target database when a PR adds one (see `CLAUDE.md` Don'ts).
6. **Image storage.** Storage → Blob → a **private** store (`unfade-images`, region `iad1`), connected to the project for Production, Preview, and Development. This sets `BLOB_READ_WRITE_TOKEN`. Uploads go from the browser straight to this store (CLAUDE.md decision 3).
7. **Environment variables.** Settings → Environment Variables, using the table below.

## Environment variables

`.env.example` lists every variable the app reads, with no values. `src/test/deploy-config.test.ts` fails if one of the variables below is missing from it, or if it gains a real value.

| Variable                | Production        | Preview               | Set by           |
| ----------------------- | ----------------- | --------------------- | ---------------- |
| `DATABASE_URL`          | Neon database     | Same Neon database    | Neon integration |
| `RESTORATION_PROVIDER`  | `replicate`       | `fake` or `replicate` | Team member      |
| `REPLICATE_API_TOKEN`   | Secret, Sensitive | Not set (uses `fake`) | Team member      |
| `SESSION_SECRET`        | Secret, Sensitive | Secret, Sensitive     | Team member      |
| `IMAGE_STORE`           | Not set (`blob`)  | Not set (`blob`)      | Default          |
| `BLOB_READ_WRITE_TOKEN` | Blob store        | Same Blob store       | Blob connection  |

- Production, Preview, and Development share one Neon database: the integration sets a single `DATABASE_URL` for all three. PR previews and local dev therefore read and write production data. Give Preview its own database (for example, Neon branches per preview) before real users arrive.
- Mark tokens **Sensitive** so they can't be read back from the dashboard.
- `RESTORATION_PROVIDER=fake` on Preview keeps PR previews from spending Replicate credits. Switch a preview to `replicate` only for a deliberate live check, and add `REPLICATE_API_TOKEN` to Preview for it.
- `SESSION_SECRET` signs the visitor cookie (and later the login cookie, #15). Without it, every route that reads or starts a session returns 500, including uploads. Generate one with `openssl rand -base64 48`, at least 32 characters, and use a different value per environment.
- Like the database, all environments share one Blob store, so previews read and write production images.
- Add new variables to this table, to `.env.example`, and to `DEPLOY_ENV_VARS` in `src/test/deploy-config.test.ts` in the same PR.
- Local development: `vercel env pull .env.local` copies the Development values. `.env*` files other than `.env.example` are git-ignored, and the test above checks that.

## Runtime

Functions use the default Node.js runtime on Fluid Compute. Never add `export const runtime = "edge"`: the Edge runtime is deprecated, and the database driver and `server-only` modules expect Node.js. `src/test/deploy-config.test.ts` fails if any file under `src/` (or `next.config.ts`) sets it.

## Checking a preview

`/deploy` (`.claude/skills/deploy/SKILL.md`) verifies the branch, pushes, opens the PR, and reports the preview URL from the Vercel check. It never deploys to production; merging to `main` does.
