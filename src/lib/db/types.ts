import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type * as schema from "./schema";

/** Any Drizzle Postgres database with our schema: Neon in the app, PGlite in tests. */
export type DbClient = PgDatabase<PgQueryResultHKT, typeof schema>;

export type Photo = typeof schema.photos.$inferSelect;
export type Restoration = typeof schema.restorations.$inferSelect;
