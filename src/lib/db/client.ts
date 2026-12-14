import "server-only";
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { parseDbEnv } from "./db-env";
import * as schema from "./schema";
import {
  assertTestDriverAllowed,
  databaseDriver,
  testDatabase,
} from "./test-driver";
import type { DbClient } from "./types";

export { parseDbEnv };

export function createDb(databaseUrl: string) {
  return drizzle({ client: neon(databaseUrl), schema });
}

export type Db = ReturnType<typeof createDb>;

let cached: Db | undefined;

/**
 * The app's database. The only way code outside src/lib/db reaches Postgres.
 * Neon by default; with DATABASE_DRIVER=pglite (e2e tests only, #20), the
 * in-memory database that src/instrumentation.ts started.
 */
export function getDb(): DbClient {
  if (databaseDriver(process.env) === "pglite") {
    assertTestDriverAllowed(process.env);
    return testDatabase();
  }
  cached ??= createDb(parseDbEnv(process.env).databaseUrl);
  return cached;
}
