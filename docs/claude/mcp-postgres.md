# Postgres MCP server (`unfade-db`)

This repo connects Claude Code to a **local development Postgres** through the [Model Context Protocol](https://modelcontextprotocol.io). Claude can then inspect the real migrated schema, run read-only SQL and plan queries with `EXPLAIN`, instead of guessing from `schema.ts`. The server is [Postgres MCP Pro](https://github.com/crystaldba/postgres-mcp) (`crystaldba/postgres-mcp`), and it runs in **restricted (read-only)** mode.

- **Configured in:** [`.mcp.json`](../../.mcp.json) (project scope, shared through git)
- **Database:** [`compose.yaml`](../../compose.yaml) (Postgres 17, `127.0.0.1:54329`, migrations applied on first start)
- **Synthetic data:** [`scripts/dev-seed.sql`](../../scripts/dev-seed.sql)
- **Demo evidence:** [`mcp-runs/`](mcp-runs/)

## Why a database server

We considered three servers: a database, Playwright, and GitHub.

- **Database (chosen):** milestone 1 is "DB schema and migrations", and the schema is the part of the app that exists today. Tests use PGlite and production uses Neon, so before this nothing let Claude look at a real Postgres with realistic row counts.
- **Playwright:** not useful until the upload, restore and compare UI exists (Sprint 1).
- **GitHub:** `gh` already covers issues and PRs in our skills, so an MCP server would add little.

## What it enables

The server exposes these tools as `mcp__unfade-db__<tool>`:

| Tool                                                 | Use in this project                                                                         |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `list_schemas`, `list_objects`, `get_object_details` | Check what the migrations actually created (columns, constraints, indexes)                  |
| `execute_sql`                                        | Read-only SQL: `pg_indexes`, `pg_constraint`, row counts, data checks                       |
| `explain_query`                                      | Planner output for the query a feature will run (FR-6 history, cron, cascades)              |
| `analyze_db_health`                                  | Index, bloat, vacuum, connection and cache-hit health checks                                |
| `analyze_query_indexes`, `analyze_workload_indexes`  | Index advice from hypothetical indexes. **Needs `hypopg`, not installed here** (see Limits) |
| `get_top_queries`                                    | Slowest queries. Needs `pg_stat_statements`, not enabled here                               |

**Restricted mode** runs every statement in a read-only transaction with a time limit, and rejects anything that writes (DDL, DML, `EXPLAIN ANALYZE`). The connection can't change the database. The tools aren't pre-approved, so Claude Code asks the first time each one is used. To skip those prompts, a team member can add `"mcp__unfade-db"` to `permissions.allow` in [`.claude/settings.json`](../../.claude/settings.json). Schema changes still go through drizzle-kit migrations.

## Setup

**Prerequisites:** Docker Desktop (or another Docker engine) and Claude Code 2.x. Nothing is installed in `package.json`.

1. **Start the dev database.** On first start, Postgres runs every `drizzle/*.sql` file in name order, so the database matches the committed migrations.

   ```bash
   docker compose up -d --wait db
   ```

2. **Load synthetic data** (optional, but query plans mean little on empty tables). It makes 2,000 users, 30,000 photos (10,000 of them visitor photos) and 60,000 restorations. No real people or photos.

   ```bash
   docker exec -i unfade-dev-pg psql -U unfade -d unfade_dev < scripts/dev-seed.sql
   ```

3. **Register the MCP server.** This was already done once and committed as `.mcp.json`, so teammates skip this step. This is the command that created it:

   ```bash
   claude mcp add --scope project unfade-db \
     -e 'DATABASE_URI=${UNFADE_DEV_DATABASE_URI:-postgresql://unfade:unfade@host.docker.internal:54329/unfade_dev}' \
     -- docker run -i --rm -e DATABASE_URI \
        crystaldba/postgres-mcp@sha256:dbbd346860d29f1543e991f30f3284bf4ab5f096d049ecc3426528f20b1b6e6b \
        --access-mode=restricted
   ```

   - `--scope project` writes `.mcp.json` in the repo root instead of your private `~/.claude.json`, so the whole team gets the same server.
   - Single quotes keep `${…}` literal. Claude Code expands it each time it starts the server, so `export UNFADE_DEV_DATABASE_URI=…` points it at another database without editing the file. The default is the compose database. Its credentials are dev-only and the port only listens on `127.0.0.1`.
   - `host.docker.internal` is how the MCP container reaches the compose port on your machine.
   - The image is pinned by digest, so everyone runs the same server build.

4. **Approve it.** Claude Code asks before starting a server from a project `.mcp.json`. Run `claude` in the repo, accept the workspace trust dialog, and approve `unfade-db`. Until then, `claude mcp get unfade-db` shows `Pending approval`. A session that was already open when the server was added won't see it, so restart Claude Code.

5. **Check it works.**

   ```bash
   claude mcp list          # unfade-db: docker run ... - ✔ Connected
   ```

   Inside a session, `/mcp` shows the server and its tools. Try asking: _"Using unfade-db, list the indexes on photos."_

For a headless run, for example in scripts or for the evidence in `mcp-runs/`, pass the config explicitly. This needs no approval prompt:

```bash
claude -p "<task>" --mcp-config .mcp.json --strict-mcp-config --allowedTools "mcp__unfade-db__*" Read
```

**Teardown:** `docker compose down` stops the database and keeps its data. `docker compose down -v` deletes it, and the next `up` re-applies the migrations. To drop the server from your own Claude Code without editing the repo, decline it at the approval prompt. `claude mcp remove unfade-db -s project` removes it for everyone.

### Why Docker rather than `uvx postgres-mcp`

The PyPI install doesn't work as of 2026-12-02:

- `uvx postgres-mcp` picked an old cached 0.1.0, which crashes against `mcp` 2.x with `AttributeError: 'Server' object has no attribute 'list_resources'`.
- 0.2.1 and 0.3.0 pin `pglast==7.2.0`, which is no longer on PyPI, so uv reports `No solution found`.

The Docker image bundles a working set of dependencies. It reports server version 1.6.0 and protocol `2024-11-05`. We use it unchanged.

## Demo: finding and fixing missing foreign-key indexes

We used the MCP connection for a whole task: audit, fix, then verify the fix.

**1. Audit** ([run 1](mcp-runs/run-01-index-audit.md): 27 turns, 75 s, $0.45, 0 denials). A fresh headless session had only the `unfade-db` tools, `Read` and `Grep`. It was asked whether the schema supports the query patterns the PRD needs: FR-6 history, the ownership check for `GET /api/restorations/:id`, decision 7's visitor cleanup cron, and the `ON DELETE CASCADE` lookups. It read `pg_indexes` and `pg_constraint` and ran `explain_query` on each pattern. It found that **neither foreign key column has an index.** Postgres doesn't create FK indexes automatically, and our migrations never added them. So every cascade delete scans the whole child table, once for each deleted parent row. The daily cron deletes about 3,400 visitor photos, which means about 3,400 full scans of `restorations`.

**2. Fix (TDD, in this PR's history).**

- 🔴 `src/lib/db/indexes.test.ts` asks PGlite's `pg_index` for an index whose first column is `photos.user_id` or `restorations.photo_id`. Both tests failed.
- 🟢 Adding `index(...).on(t.userId, t.createdAt)` and `index(...).on(t.photoId, t.createdAt)` to `schema.ts`, then running `npm run db:generate -- --name fk_indexes`, produced [`drizzle/0003_fk_indexes.sql`](../../drizzle/0003_fk_indexes.sql).
- Lint, format, typecheck and `db:check` pass, and all 65 tests pass.

**3. Verify** ([run 2](mcp-runs/run-02-verify-indexes.md): 13 turns, 30 s, $0.25, 0 denials). We applied 0003 to the dev database and ran `ANALYZE`. A second fresh session then re-planned the same queries through the MCP server:

| Pattern                                         | Before (run 1)                       | After (run 2)                               |
| ----------------------------------------------- | ------------------------------------ | ------------------------------------------- |
| FR-6 history: user's restorations, top 20       | Hash Join over 2 Seq Scans, **3342** | Nested Loop over both new indexes, **164**  |
| Cascade users → photos (`user_id = $1`)         | Seq Scan, **1005**                   | Index Only Scan, **4.5**                    |
| Cascade photos → restorations (`photo_id = $1`) | Seq Scan, **2329**                   | Index Only Scan, **4.5**                    |
| Visitor cleanup (`user_id IS NULL`, > 24 h)     | Seq Scan, **1155**                   | Bitmap Index Scan on the new index, **989** |
| Ownership check (`restorations.id = $1`)        | PK index scans, **16.7**             | unchanged (already fine)                    |

The numbers are planner cost estimates, not timings, because restricted mode doesn't allow `EXPLAIN ANALYZE`. The cleanup query improves least because it matches about a quarter of `photos`. In run 2 the session guessed that table statistics might be stale. They weren't: `ANALYZE` ran just before the session. The overestimate comes from the planner's guess for `created_at < now() - interval`.

## Limits and rules

- **Dev data only.** Don't point `UNFADE_DEV_DATABASE_URI` at production Neon. Production data includes users' emails, and CLAUDE.md forbids logging or exposing them. Tool results go into the model's context. A Neon preview branch with synthetic data is acceptable, still in restricted mode.
- **No measured timings.** Restricted mode rejects `EXPLAIN ANALYZE`. To time a query, run it yourself with `psql` against the dev container.
- **No index advice tools.** `analyze_query_indexes`, `analyze_workload_indexes` and `explain_query`'s `hypothetical_indexes` need the `hypopg` extension, and `postgres:17-alpine` doesn't include it. All three report that, as seen in run 1. Using an image with `hypopg` would turn them on. Adding that is a separate decision, because it changes the dev image.
- **Seed data shapes plans.** On the empty compose database the planner picks Seq Scans for everything, so load `scripts/dev-seed.sql` first.
- **Migrations after first start:** the compose database applies `drizzle/*.sql` only when its volume is first created. After pulling a new migration, run `docker compose down -v && docker compose up -d --wait db`, or apply the new file with `psql` as in step 2. `npm run db:migrate` needs a `pg` driver, which the project doesn't install.
- In run 1, the session also ran one `grep` with `Bash` to check the installed drizzle-orm `index()` API, even though `Bash` wasn't in `--allowedTools`. Claude Code lets simple read-only commands run without a prompt, so it shows as 0 denials.

## Troubleshooting

| Symptom                                       | Fix                                                                                            |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `claude mcp list` shows `✘ Failed to connect` | `docker compose up -d --wait db`, then check `docker ps` lists `unfade-dev-pg`                 |
| `Pending approval`                            | Run `claude` in the repo, accept the trust dialog and approve `unfade-db`                      |
| No `mcp__unfade-db__*` tools in a session     | The session was open before the server was added or approved: restart it                       |
| Tables missing                                | The volume predates the migrations: `docker compose down -v && docker compose up -d --wait db` |
