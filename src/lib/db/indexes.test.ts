import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { setupTestDb } from "./test-db";

const testDb = setupTestDb();

/** Names of the indexes on `table` whose first key column is `column`. */
async function indexesLeadingWith(table: string, column: string) {
  const result = await testDb().execute<{ name: string }>(sql`
    select i.relname as name
    from pg_index x
    join pg_class i on i.oid = x.indexrelid
    join pg_class t on t.oid = x.indrelid
    join pg_attribute a on a.attrelid = t.oid and a.attnum = x.indkey[0]
    where t.relname = ${table} and a.attname = ${column}
  `);
  return result.rows.map((row) => row.name);
}

// Postgres does not index foreign-key columns on its own. Without these, every
// ON DELETE CASCADE and every per-user history query scans the whole table.
describe("foreign-key indexes", () => {
  it("indexes photos.user_id for the user cascade, history, and visitor cleanup", async () => {
    expect(await indexesLeadingWith("photos", "user_id")).not.toHaveLength(0);
  });

  it("indexes restorations.photo_id for the photo cascade and history join", async () => {
    expect(
      await indexesLeadingWith("restorations", "photo_id"),
    ).not.toHaveLength(0);
  });

  it("indexes photos.visitor_session_id for visitor lookups and cleanup (#9)", async () => {
    expect(
      await indexesLeadingWith("photos", "visitor_session_id"),
    ).not.toHaveLength(0);
  });
});
