# MCP run 2: verify the index fix

After `drizzle/0003_fk_indexes.sql` was applied to the dev database (and `ANALYZE` run), a second fresh headless session re-plans the same queries through the `unfade-db` MCP server to compare against run 1.

| Field              | Value                                  |
| ------------------ | -------------------------------------- |
| Session id         | `b48424c6-dcd2-4e80-b9af-1d3e5150aae0` |
| MCP servers        | `unfade-db`: connected                 |
| Model              | `claude-opus-5-5`                      |
| Turns              | 13                                     |
| Time               | 30 s                                   |
| Cost               | $0.25                                  |
| Permission denials | 0                                      |

## Tool calls

Each call in order, with the start of its result. Inputs and results are shortened.

| #   | Tool                      | Input                                                                                                                                                                                                      | Result                                                                                                                                                                                                     |
| --- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `ToolSearch`              | {"query": "select:mcp__unfade-db__execute_sql,mcp__unfade-db__explain_query"}                                                                                                                              |                                                                                                                                                                                                            |
| 2   | `Read`                    | {"file_path": "drizzle/0003_fk_indexes.sql"}                                                                                                                                                               | 1 CREATE INDEX "photos_user_id_created_at_idx" ON "photos" USING btree ("user_id","created_at");--> statement-breakpoint 2 CREATE INDEX "restorations_photo_id_created_at_idx" ON "restorations" USING b … |
| 3   | `unfade-db/execute_sql`   | {"sql": "SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname='public' AND tablename IN ('photos','restorations') ORDER BY tablename, indexname"}                                        | [{'tablename': 'photos', 'indexname': 'photos_pkey', 'indexdef': 'CREATE UNIQUE INDEX photos_pkey ON public.photos USING btree (id)'}, {'tablename': 'photos', 'indexname': 'photos_user_id_created_at_i … |
| 4   | `unfade-db/execute_sql`   | {"sql": "SELECT (SELECT user_id FROM photos WHERE user_id IS NOT NULL GROUP BY user_id ORDER BY count(_) DESC LIMIT 1) AS u, (SELECT photo_id FROM restorations GROUP BY photo_id ORDER BY count(_) DESC … | [{'u': UUID('00065ee4-43fe-4765-9429-ad5f41e5369e'), 'p': UUID('000964bf-0298-4c59-a37d-d27c67502eba'), 'photos_n': 30000, 'visitor_n': 10000, 'stale_n': 3388, 'rest_n': 60000}]                          |
| 5   | `unfade-db/explain_query` | {"sql": "SELECT r.id, r.options_json, r.status, r.result_url, r.created_at, p.original_url, p.file_name FROM restorations r JOIN photos p ON p.id = r.photo_id WHERE p.user_id = '00065ee4-43fe-4765-942 … | → Limit (Cost: 163.76..163.81) [Rows: 20] → Sort (Cost: 163.76..163.81) [Rows: 20] → Nested Loop (Cost: 8.80..163.33) [Rows: 20] → Bitmap Heap Scan (Cost: 4.37..40.71) on photos [Rows: 10] → Bitmap In … |
| 6   | `unfade-db/explain_query` | {"sql": "SELECT id, original_url FROM photos WHERE user_id IS NULL AND created_at < now() - interval '24 hours'"}                                                                                          | → Bitmap Heap Scan (Cost: 223.47..988.66) on photos [Rows: 7725] → Bitmap Index Scan (Cost: 0.00..221.54) [Rows: 7725]                                                                                     |
| 7   | `unfade-db/explain_query` | {"sql": "SELECT 1 FROM restorations WHERE photo_id = '000964bf-0298-4c59-a37d-d27c67502eba'"}                                                                                                              | → Index Only Scan (Cost: 0.41..4.45) on restorations [Rows: 2]                                                                                                                                             |
| 8   | `unfade-db/explain_query` | {"sql": "SELECT 1 FROM photos WHERE user_id = '00065ee4-43fe-4765-9429-ad5f41e5369e'"}                                                                                                                     | → Index Only Scan (Cost: 0.29..4.46) on photos [Rows: 10]                                                                                                                                                  |
| 9   | `unfade-db/execute_sql`   | {"sql": "EXPLAIN (FORMAT TEXT) SELECT r.id, r.options_json, r.status, r.result_url, r.created_at, p.original_url, p.file_name FROM restorations r JOIN photos p ON p.id = r.photo_id WHERE p.user_id = ' … | [{'QUERY PLAN': 'Limit (cost=163.76..163.81 rows=20 width=248)'}, {'QUERY PLAN': ' -> Sort (cost=163.76..163.81 rows=20 width=248)'}, {'QUERY PLAN': ' Sort Key: r.created_at DESC'}, {'QUERY PLAN': ' - … |
| 10  | `unfade-db/execute_sql`   | {"sql": "EXPLAIN (FORMAT TEXT) SELECT id, original_url FROM photos WHERE user_id IS NULL AND created_at < now() - interval '24 hours'"}                                                                    | [{'QUERY PLAN': 'Bitmap Heap Scan on photos (cost=223.47..988.66 rows=7725 width=93)'}, {'QUERY PLAN': " Recheck Cond: ((user_id IS NULL) AND (created_at < (now() - '24:00:00'::interval)))"}, {'QUERY …  |
| 11  | `unfade-db/execute_sql`   | {"sql": "EXPLAIN (FORMAT TEXT) SELECT 1 FROM restorations WHERE photo_id = '000964bf-0298-4c59-a37d-d27c67502eba'"}                                                                                        | [{'QUERY PLAN': 'Index Only Scan using restorations_photo_id_created_at_idx on restorations (cost=0.41..4.45 rows=2 width=4)'}, {'QUERY PLAN': " Index Cond: (photo_id = '000964bf-0298-4c59-a37d-d27c67 … |
| 12  | `unfade-db/execute_sql`   | {"sql": "EXPLAIN (FORMAT TEXT) SELECT 1 FROM photos WHERE user_id = '00065ee4-43fe-4765-9429-ad5f41e5369e'"}                                                                                               | [{'QUERY PLAN': 'Index Only Scan using photos_user_id_created_at_idx on photos (cost=0.29..4.46 rows=10 width=4)'}, {'QUERY PLAN': " Index Cond: (user_id = '00065ee4-43fe-4765-9429-ad5f41e5369e'::uuid … |

## Final output (word for word)

Both indexes exist, and the planner now uses one of them in all four patterns. No Seq Scan is left in any plan.

**1. Indexes in `pg_indexes`** (they match `drizzle/0003_fk_indexes.sql`)

- `photos_user_id_created_at_idx`: `btree (user_id, created_at)` on `photos`
- `restorations_photo_id_created_at_idx`: `btree (photo_id, created_at)` on `restorations`

**2. Inputs:** user `00065ee4-…369e` (10 photos), photo `000964bf-…2eba` (the photo with the most restorations, which is 2). The tables hold 30,000 photos (10,000 of them visitor photos) and 60,000 restorations. These are plain EXPLAIN estimates, not ANALYZE. I ran `EXPLAIN (FORMAT TEXT)` through `execute_sql` to get the index names, because the `explain_query` summary leaves them out.

**3. Results**

| Pattern                        | Before                                | After: plan node                                                                                                    | After cost | New index used?                                                                                       |
| ------------------------------ | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ---------- | ----------------------------------------------------------------------------------------------------- |
| a. history page (join, top 20) | 3342.13, Hash Join over two Seq Scans | Limit → Sort → Nested Loop: Bitmap Heap/Index Scan on `photos` + Bitmap Heap/Index Scan on `restorations` per photo | 163.81     | Yes, both: `photos_user_id_created_at_idx` (outer) and `restorations_photo_id_created_at_idx` (inner) |
| b. visitor cleanup (>24h)      | 1155, Seq Scan                        | Bitmap Heap Scan ← Bitmap Index Scan, `Index Cond: user_id IS NULL AND created_at < now()-24h`                      | 988.66     | Yes, `photos_user_id_created_at_idx` (both columns in the Index Cond)                                 |
| c. photos→restorations cascade | 2329, Seq Scan                        | Index Only Scan, `Index Cond: photo_id = …`                                                                         | 4.45       | Yes, `restorations_photo_id_created_at_idx`                                                           |
| d. users→photos cascade        | 1005, Seq Scan                        | Index Only Scan, `Index Cond: user_id = …`                                                                          | 4.46       | Yes, `photos_user_id_created_at_idx`                                                                  |

**Notes from the plans:**

- **a:** The plan still has a Sort on `r.created_at DESC`. The planner finds the user's photos through the index, then their restorations, then sorts about 20 estimated rows. The index can't return rows already in order, because the sort is on `restorations.created_at` across many photos. At this size the sort costs almost nothing (it adds about 0.5). The cost would grow for a user with thousands of restorations, but this seed data doesn't show that.
- **b:** This one improved least (1155 → 988.66, about 15%), because it matches a large share of the table. The planner estimates 7,725 rows (about 26% of `photos`), so most of the cost is the Bitmap Heap Scan reading table pages, not the index lookup. A direct `count(*)` returned 3,388 matching rows, so the estimate is about 2.3× too high. Table statistics may be stale after the seed, and running `ANALYZE photos` would probably bring the estimate down. I didn't run it because the connection is read-only and you asked for no changes. This query runs once a day from the cleanup cron job, so the smaller gain matters little.
- **c and d** (the foreign-key cascade lookups) changed most, from full scans costing about 1,000 to 2,300 to Index Only Scans costing about 4.5.
