# MCP run 1: schema index audit

A fresh headless session (`claude -p … --mcp-config .mcp.json --strict-mcp-config --allowedTools 'mcp__unfade-db__*' Read Grep`) audits whether the migrated schema supports the PRD's query patterns, using only the `unfade-db` Postgres MCP server for database evidence. Database: `compose.yaml` dev Postgres with migrations 0000–0002 and `scripts/dev-seed.sql`.

| Field              | Value                                  |
| ------------------ | -------------------------------------- |
| Session id         | `8db96199-692d-44ac-9c60-652eaa108059` |
| MCP servers        | `unfade-db`: connected                 |
| Model              | `claude-opus-5-5`                      |
| Turns              | 27                                     |
| Time               | 75 s                                   |
| Cost               | $0.45                                  |
| Permission denials | 0                                      |

## Tool calls

Each call in order, with the start of its result. Inputs and results are shortened.

| #   | Tool                                 | Input                                                                                                                                                                                                         | Result                                                                                                                                                                                                       |
| --- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | `ToolSearch`                         | {"query": "select:mcp__unfade-db__analyze_db_health,mcp__unfade-db__analyze_query_indexes,mcp__unfade-db__analyze_workload_indexes,mcp__unfade-db__execute_sql,mcp__unfade-db__explain_query,mcp__unfade …    |                                                                                                                                                                                                              |
| 2   | `Read`                               | {"file_path": "src/lib/db/schema.ts"}                                                                                                                                                                         | 1 import { sql } from "drizzle-orm"; 2 import type { RestorationOptions } from "@/lib/domain/restoration-options"; 3 import { RESTORATION_STATUSES } from "@/lib/domain/restoration-status"; 4 import { …    |
| 3   | `unfade-db/list_objects`             | {"schema_name": "public"}                                                                                                                                                                                     | [{'schema': 'public', 'name': 'photos', 'type': 'BASE TABLE'}, {'schema': 'public', 'name': 'restorations', 'type': 'BASE TABLE'}, {'schema': 'public', 'name': 'users', 'type': 'BASE TABLE'}]              |
| 4   | `unfade-db/execute_sql`              | {"sql": "SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname='public' ORDER BY tablename, indexname;"}                                                                                     | [{'tablename': 'photos', 'indexname': 'photos_pkey', 'indexdef': 'CREATE UNIQUE INDEX photos_pkey ON public.photos USING btree (id)'}, {'tablename': 'restorations', 'indexname': 'restorations_pkey', ' …   |
| 5   | `unfade-db/execute_sql`              | {"sql": "SELECT conrelid::regclass AS tbl, conname, contype, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE connamespace='public'::regnamespace ORDER BY 1,2;"}                                    | [{'tbl': 'users', 'conname': 'users_pkey', 'contype': 'p', 'def': 'PRIMARY KEY (id)'}, {'tbl': 'photos', 'conname': 'photos_height_positive', 'contype': 'c', 'def': 'CHECK ((height > 0))'}, {'tbl': 'p …   |
| 6   | `unfade-db/execute_sql`              | {"sql": "SELECT relname, n_live_tup, last_analyze, last_autoanalyze FROM pg_stat_user_tables ORDER BY relname;"}                                                                                              | [{'relname': 'photos', 'n_live_tup': 30000, 'last_analyze': datetime.datetime(2026, 12, 2, 22, 17, 53, 607717, tzinfo=datetime.timezone.utc), 'last_autoanalyze': datetime.datetime(2026, 12, 2, 22, 18, …   |
| 7   | `unfade-db/execute_sql`              | {"sql": "SELECT (SELECT p.user_id FROM photos p WHERE p.user_id IS NOT NULL GROUP BY p.user_id ORDER BY count(*) DESC LIMIT 1) AS busy_user, (SELECT r.id FROM restorations r LIMIT 1 OFFSET 30000) AS s …    | [{'busy_user': UUID('7f23196c-7963-4f60-84b7-bfdb5620df87'), 'some_restoration': UUID('7fd4e2ad-5d8a-4089-bc47-c5a6f42c2f23'), 'some_photo': UUID('6ca37748-2b78-4966-8c5d-bd23dd32deb4'), 'stale_visito …   |
| 8   | `unfade-db/explain_query`            | {"sql": "SELECT r.id, r.options_json, r.status, r.result_url, r.created_at, p.original_url, p.file_name FROM restorations r JOIN photos p ON p.id = r.photo_id WHERE p.user_id = '7f23196c-7963-4f60-84b …    | Error: Error executing explain plan: Error validating query: EXPLAIN (FORMAT JSON, ANALYZE) SELECT r.id, r.options_json, r.status, r.result_url, r.created_at, p.original_url, p.file_name FROM restorat …   |
| 9   | `unfade-db/explain_query`            | {"sql": "SELECT r.id, r.status, r.result_url, r.error, p.user_id FROM restorations r JOIN photos p ON p.id = r.photo_id WHERE r.id = '7fd4e2ad-5d8a-4089-bc47-c5a6f42c2f23'", "analyze": true}                | Error: Error executing explain plan: Error validating query: EXPLAIN (FORMAT JSON, ANALYZE) SELECT r.id, r.status, r.result_url, r.error, p.user_id FROM restorations r JOIN photos p ON p.id = r.photo_ …   |
| 10  | `unfade-db/explain_query`            | {"sql": "SELECT id, original_url FROM photos WHERE user_id IS NULL AND created_at < now() - interval '24 hours'", "analyze": true}                                                                            | Error: Error executing explain plan: Error validating query: EXPLAIN (FORMAT JSON, ANALYZE) SELECT id, original_url FROM photos WHERE user_id IS NULL AND created_at < now() - interval '24 hours'           |
| 11  | `unfade-db/explain_query`            | {"sql": "SELECT 1 FROM restorations WHERE photo_id = '6ca37748-2b78-4966-8c5d-bd23dd32deb4'", "analyze": true}                                                                                                | Error: Error executing explain plan: Error validating query: EXPLAIN (FORMAT JSON, ANALYZE) SELECT 1 FROM restorations WHERE photo_id = '6ca37748-2b78-4966-8c5d-bd23dd32deb4'                               |
| 12  | `unfade-db/explain_query`            | {"sql": "SELECT 1 FROM photos WHERE user_id = '7f23196c-7963-4f60-84b7-bfdb5620df87'", "analyze": true}                                                                                                       | Error: Error executing explain plan: Error validating query: EXPLAIN (FORMAT JSON, ANALYZE) SELECT 1 FROM photos WHERE user_id = '7f23196c-7963-4f60-84b7-bfdb5620df87'                                      |
| 13  | `unfade-db/explain_query`            | {"sql": "SELECT r.id, r.options_json, r.status, r.result_url, r.created_at, p.original_url, p.file_name FROM restorations r JOIN photos p ON p.id = r.photo_id WHERE p.user_id = '7f23196c-7963-4f60-84b …    | → Limit (Cost: 3342.08..3342.13) [Rows: 20] → Sort (Cost: 3342.08..3342.13) [Rows: 20] → Hash Join (Cost: 1005.12..3341.65) [Rows: 20] → Seq Scan (Cost: 0.00..2179.00) on restorations [Rows: 60000] → …    |
| 14  | `unfade-db/explain_query`            | {"sql": "SELECT r.id, r.status, r.result_url, r.error, p.user_id FROM restorations r JOIN photos p ON p.id = r.photo_id WHERE r.id = '7fd4e2ad-5d8a-4089-bc47-c5a6f42c2f23'"}                                 | → Nested Loop (Cost: 0.70..16.74) [Rows: 1] → Index Scan (Cost: 0.41..8.43) on restorations [Rows: 1] → Index Scan (Cost: 0.29..8.30) on photos [Rows: 1]                                                    |
| 15  | `unfade-db/explain_query`            | {"sql": "SELECT id, original_url FROM photos WHERE user_id IS NULL AND created_at < now() - interval '24 hours'"}                                                                                             | → Seq Scan (Cost: 0.00..1155.00) on photos [Rows: 7721] Filter: ((user_id IS NULL) AND (created_at < (now() - '24:00:00'::interval)))                                                                        |
| 16  | `unfade-db/explain_query`            | {"sql": "SELECT 1 FROM restorations WHERE photo_id = '6ca37748-2b78-4966-8c5d-bd23dd32deb4'"}                                                                                                                 | → Seq Scan (Cost: 0.00..2329.00) on restorations [Rows: 2] Filter: (photo_id = '6ca37748-2b78-4966-8c5d-bd23dd32deb4'::uuid)                                                                                 |
| 17  | `unfade-db/explain_query`            | {"sql": "SELECT 1 FROM photos WHERE user_id = '7f23196c-7963-4f60-84b7-bfdb5620df87'"}                                                                                                                        | → Seq Scan (Cost: 0.00..1005.00) on photos [Rows: 10] Filter: (user_id = '7f23196c-7963-4f60-84b7-bfdb5620df87'::uuid)                                                                                       |
| 18  | `unfade-db/explain_query`            | {"sql": "SELECT r.id, r.options_json, r.status, r.result_url, r.created_at, p.original_url, p.file_name FROM restorations r JOIN photos p ON p.id = r.photo_id WHERE p.user_id = '7f23196c-7963-4f60-84b …    | The **hypopg** extension is not available on this PostgreSQL server. To install HypoPG: 1. For Debian/Ubuntu: 'sudo apt-get install postgresql-17-hypopg' 2. For RHEL/CentOS: 'sudo yum install postgres …   |
| 19  | `unfade-db/explain_query`            | {"sql": "SELECT id, original_url FROM photos WHERE user_id IS NULL AND created_at < now() - interval '24 hours'", "hypothetical_indexes": [{"table": "photos", "columns": ["user_id", "created_at"]}]}        | The **hypopg** extension is not available on this PostgreSQL server. To install HypoPG: 1. For Debian/Ubuntu: 'sudo apt-get install postgresql-17-hypopg' 2. For RHEL/CentOS: 'sudo yum install postgres …   |
| 20  | `unfade-db/explain_query`            | {"sql": "SELECT 1 FROM restorations WHERE photo_id = '6ca37748-2b78-4966-8c5d-bd23dd32deb4'", "hypothetical_indexes": [{"table": "restorations", "columns": ["photo_id", "created_at"]}]}                     | The **hypopg** extension is not available on this PostgreSQL server. To install HypoPG: 1. For Debian/Ubuntu: 'sudo apt-get install postgresql-17-hypopg' 2. For RHEL/CentOS: 'sudo yum install postgres …   |
| 21  | `unfade-db/explain_query`            | {"sql": "SELECT 1 FROM photos WHERE user_id = '7f23196c-7963-4f60-84b7-bfdb5620df87'", "hypothetical_indexes": [{"table": "photos", "columns": ["user_id", "created_at"]}]}                                   | The **hypopg** extension is not available on this PostgreSQL server. To install HypoPG: 1. For Debian/Ubuntu: 'sudo apt-get install postgresql-17-hypopg' 2. For RHEL/CentOS: 'sudo yum install postgres …   |
| 22  | `unfade-db/analyze_query_indexes`    | {"queries": ["SELECT r.id, r.options_json, r.status, r.result_url, r.created_at, p.original_url, p.file_name FROM restorations r JOIN photos p ON p.id = r.photo_id WHERE p.user_id = '7f23196c-7963-4f6 …    | {'error': 'The **hypopg** extension is not available on this PostgreSQL server.\n\nTo install HypoPG:\n1. For Debian/Ubuntu: 'sudo apt-get install postgresql-17-hypopg'\n2. For RHEL/CentOS: 'sudo yum …    |
| 23  | `unfade-db/analyze_workload_indexes` | {}                                                                                                                                                                                                            | {'error': 'The **hypopg** extension is not available on this PostgreSQL server.\n\nTo install HypoPG:\n1. For Debian/Ubuntu: 'sudo apt-get install postgresql-17-hypopg'\n2. For RHEL/CentOS: 'sudo yum …    |
| 24  | `unfade-db/analyze_db_health`        | {}                                                                                                                                                                                                            | Invalid index check: No invalid indexes found. Duplicate index check: No duplicate indexes found. Index bloat: No bloated indexes found. Unused index check: No unused indexes found. Connection health: …   |
| 25  | `unfade-db/execute_sql`              | {"sql": "SELECT (SELECT count(*) FROM pg_available_extensions WHERE name='hypopg') AS hypopg_available, (SELECT string_agg(extname, ',') FROM pg_extension) AS installed, (SELECT round(avg(c),1) FROM ( …    | [{'hypopg_available': 0, 'installed': 'plpgsql', 'avg_photos_per_user': Decimal('10.0'), 'avg_restorations_per_photo': Decimal('2.0'), 'photos_size': '5040 kB', 'restorations_size': '12 MB', 'version' …   |
| 26  | `Bash`                               | {"command": "grep -m1 '\"version\"' node_modules/drizzle-orm/package.json && grep -nE \"export declare function (index\|uniqueIndex)\|on\\(\\.\\.\\.columns\|desc\\(\\)\" node_modules/drizzle-orm/pg-core/ … | "version": "0.45.4", 42: on(...columns: [Partial<ExtraConfigColumn> \| SQL, ...Partial<ExtraConfigColumn \| SQL>[]]): IndexBuilder; 77:export declare function index(name?: string): IndexBuilderOn; 78:ex … |

## Final output (word for word)

## Schema index audit: unfade-db (local dev, PG 17.12, read-only)

The schema has no index on either foreign-key column. Three of the four patterns sequentially scan a whole table. The worst case is FK cascade deletes, which scan all of `restorations` once for every photo deleted.

### 1. What exists in the database

| Table        | Rows                    | Indexes                                                          | Constraints                                                             |
| ------------ | ----------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------- |
| users        | 2,000                   | `users_pkey (id)`, `users_email_lower_idx UNIQUE (lower(email))` | PK                                                                      |
| photos       | 30,000 (10,000 visitor) | `photos_pkey (id)` only                                          | PK, FK `user_id → users(id) ON DELETE CASCADE`, width/height > 0 checks |
| restorations | 60,000                  | `restorations_pkey (id)` only                                    | PK, FK `photo_id → photos(id) ON DELETE CASCADE`                        |

Postgres does not create indexes on FK columns automatically, and none were added. That leaves `photos.user_id` and `restorations.photo_id` unindexed. The seed data averages 10 photos per user and 2 restorations per photo, and 3,378 visitor photos are currently older than 24 h.

### 2. Plans (plain EXPLAIN, estimated cost)

| Pattern                                                                                    | Plan before                                                                                                                                                                      | Problem                                                                                                                                                        | Recommended index                                                                                    |
| ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| **a. FR-6 "My photos"** (join on `p.user_id = $1`, order by `r.created_at DESC`, LIMIT 20) | Limit → Sort → **Hash Join**, built from a **Seq Scan on photos** (cost 1005, 10 rows kept) and a **Seq Scan on restorations** (cost 2179, all 60,000 rows). Total cost **3342** | Two full scans to return about 20 rows. Cost grows with total table size, not with the user's own photo count.                                                 | `photos (user_id, created_at)` + `restorations (photo_id, created_at)`                               |
| **b. Ownership check** (`r.id = $1` join to the photo's `user_id`)                         | Nested Loop → Index Scan on `restorations_pkey` → Index Scan on `photos_pkey`. Total cost **16.74**                                                                              | None. Both lookups are primary keys.                                                                                                                           | None needed                                                                                          |
| **c. Visitor cleanup cron** (`user_id IS NULL AND created_at < now() - 24h`)               | **Seq Scan on photos**, cost **1155**, 7,721 rows estimated (an actual `count(*)` returned 3,378)                                                                                | Full scan. At this size it's tolerable because the query returns about 11% of the table. The bigger cost is the delete cascade in row (d).                     | `photos (user_id, created_at)` (btree indexes NULLs, so `IS NULL AND created_at <` is a range on it) |
| **d1. Cascade users → photos** (FK trigger runs `photos WHERE user_id = $1`)               | **Seq Scan on photos**, cost **1005**                                                                                                                                            | One full scan of photos for every user deleted                                                                                                                 | `photos (user_id, …)`                                                                                |
| **d2. Cascade photos → restorations** (FK trigger runs `restorations WHERE photo_id = $1`) | **Seq Scan on restorations**, cost **2329** to find 2 rows                                                                                                                       | Runs once **per deleted photo**. The daily cron deleting 3,378 photos means about 3,378 full scans of a 60,000-row table. Deleting one account means about 10. | `restorations (photo_id, …)`                                                                         |

### 3. Tool failures

- **EXPLAIN ANALYZE:** rejected every time with `Error validating query: EXPLAIN (FORMAT JSON, ANALYZE) …`. The restricted-mode validator doesn't allow ANALYZE (it actually executes the query), so every cost above is a planner estimate, not a measured time. For pattern c I ran a separate `count(*)` to get the real row count, which is how I know the 7,721 estimate is about 2.3× too high.
- **Hypothetical indexes, `analyze_query_indexes`, `analyze_workload_indexes`:** all three failed with "The **hypopg** extension is not available on this PostgreSQL server." I confirmed this: `pg_available_extensions` has no hypopg, and only `plpgsql` is installed. So I couldn't produce an "after" plan. The recommendations come from the plans above plus standard btree behaviour, not from a tool-checked plan.

### 4. `analyze_db_health`

Everything passed: no invalid, duplicate, bloated or unused indexes; 7 connections; no wraparound risk; no sequences (UUID keys); no replicas; 100% cache hit rate for indexes and tables; no invalid constraints. "No unused indexes" is expected because only PK and email indexes exist. The health check can't detect missing indexes, so it doesn't contradict the findings above.

### 5. Proposed Drizzle change (`src/lib/db/schema.ts`)

I checked this against the installed drizzle-orm 0.45.4: `index(name?)` and `.on(...columns)` are exported from `drizzle-orm/pg-core`. I haven't applied it.

```ts
import {
  check,
  index, // add
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const photos = pgTable("photos", {/* columns unchanged */}, (t) => [
  check("photos_width_positive", sql`${t.width} > 0`),
  check("photos_height_positive", sql`${t.height} > 0`),
  // FK cascade from users, FR-6 per-user lookup, and the visitor cron
  // (user_id IS NULL AND created_at < cutoff).
  index("photos_user_id_created_at_idx").on(t.userId, t.createdAt),
]);

export const restorations = pgTable(
  "restorations",
  {/* columns unchanged */},
  (t) => [
    // FK cascade from photos (one lookup per deleted photo) and the FR-6 join.
    index("restorations_photo_id_created_at_idx").on(t.photoId, t.createdAt),
  ],
);
```

After that, run `npm run db:generate` to create a new migration (don't edit applied ones), and `npm run db:check`.

### Limits of these recommendations

- **FR-6 sorting:** the sort on `r.created_at` spans all of a user's photos, so no single index removes the Sort node. With these indexes it should sort about 20 rows instead of hash-joining 60,000. I couldn't verify that here (no ANALYZE, no hypopg).
- **Cron and small tables:** at this table size (photos is 5 MB) the planner may still pick a Seq Scan for pattern c, since it returns about 11% of rows. The index mainly helps as visitor photos pile up. What actually helps the cron is the `restorations.photo_id` index, which turns its cascade from thousands of full scans into index lookups.
- **Partial index option:** a smaller alternative for the cron is `index("photos_visitor_created_at_idx").on(t.createdAt).where(sql\`${t.userId} is null\`)`. It isn't needed if you take the composite above, because the composite already covers that query.
- **Checking the "after" plans:** to get them, either install hypopg in `compose.yaml`'s Postgres image, or apply the migration locally and rerun EXPLAIN ANALYZE outside restricted mode.
