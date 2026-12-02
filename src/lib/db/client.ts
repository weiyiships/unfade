import "server-only";
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { parseDbEnv } from "./db-env";
import * as schema from "./schema";

export { parseDbEnv };

export function createDb(databaseUrl: string) {
  return drizzle({ client: neon(databaseUrl), schema });
}

export type Db = ReturnType<typeof createDb>;

let cached: Db | undefined;

/** The app's database. The only way code outside src/lib/db reaches Postgres. */
export function getDb(): Db {
  cached ??= createDb(parseDbEnv(process.env).databaseUrl);
  return cached;
}
