import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, describe, expect, it } from "vitest";
import * as schema from "./schema";

const MIGRATIONS = path.join(process.cwd(), "drizzle");
// 0004 adds photos.visitor_session_id; later migrations backfill it and then
// add the exactly-one-owner check (#9).
const LAST_BEFORE_BACKFILL = 4;

type Journal = { entries: { idx: number }[] };

/** A copy of drizzle/ whose journal stops at migration `lastIdx`. */
function migrationsUpTo(lastIdx: number) {
  const dir = mkdtempSync(path.join(tmpdir(), "unfade-migrations-"));
  cpSync(MIGRATIONS, dir, { recursive: true });
  const journalPath = path.join(dir, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8")) as Journal;
  journal.entries = journal.entries.filter((e) => e.idx <= lastIdx);
  writeFileSync(journalPath, JSON.stringify(journal));
  return dir;
}

const client = new PGlite();
const db = drizzle({ client, schema });
const partial = migrationsUpTo(LAST_BEFORE_BACKFILL);

afterAll(async () => {
  await client.close();
  rmSync(partial, { recursive: true, force: true });
});

describe("visitor_session_id backfill (#9)", () => {
  it("gives legacy visitor photos an owner so the check applies", async () => {
    await migrate(db, { migrationsFolder: partial });
    await db.execute(
      sql`insert into photos (original_url, file_name, width, height) values ('https://blob.example/originals/legacy.jpg', 'legacy.jpg', 10, 10)`,
    );

    await migrate(db, { migrationsFolder: MIGRATIONS });

    const { rows } = await db.execute<{ owners: number }>(
      sql`select num_nonnulls(user_id, visitor_session_id) as owners from photos`,
    );
    expect(rows).toEqual([{ owners: 1 }]);
  });
});
