import { databaseDriver, startTestDatabase } from "./lib/db/test-driver";

/**
 * Starts the in-memory test database when DATABASE_DRIVER=pglite (#20).
 * Throws in production or on Vercel, so such a server fails to start.
 */
export async function startTestDatabaseIfConfigured(): Promise<void> {
  if (databaseDriver(process.env) !== "pglite") return;
  await startTestDatabase(process.env);
}
