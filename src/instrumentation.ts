/**
 * Runs once when a server starts, before it serves requests. Only used to
 * start the in-memory test database for e2e runs (DATABASE_DRIVER=pglite,
 * #20). In every other environment it does nothing.
 */
export async function register(): Promise<void> {
  // A literal check, so the edge build of this file drops the Node-only import.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startTestDatabaseIfConfigured } =
      await import("./instrumentation-node");
    await startTestDatabaseIfConfigured();
  }
}
