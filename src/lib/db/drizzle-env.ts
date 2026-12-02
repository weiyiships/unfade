import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { parseDbEnv } from "./db-env";

// drizzle-kit loads only `.env`, but our setup puts DATABASE_URL in
// `.env.local` (`vercel env pull`, .env.example). Read it here.

/** drizzle-kit commands that connect to the database. */
const COMMANDS_NEEDING_DB = new Set([
  "migrate",
  "push",
  "pull",
  "introspect",
  "studio",
]);

type DrizzleEnvInput = {
  /** Project root; `.env.local` is read from here. */
  cwd: string;
  /** The real environment (shell, CI, Vercel). */
  env: Record<string, string | undefined>;
  /** `process.argv` of the drizzle-kit process; argv[2] is the command. */
  argv: readonly string[];
};

/**
 * The `dbCredentials.url` for drizzle.config.ts. The real environment wins
 * over `.env.local`. Commands that connect get a validated URL (same message
 * as the app); `generate` and `check` work without one, as in CI.
 */
export function resolveDrizzleDatabaseUrl({
  cwd,
  env,
  argv,
}: DrizzleEnvInput): string {
  const envLocalPath = join(cwd, ".env.local");
  const envLocal = existsSync(envLocalPath)
    ? parseEnv(readFileSync(envLocalPath, "utf8"))
    : {};
  const merged = { ...envLocal, ...env };

  const command = argv[2];
  if (command !== undefined && COMMANDS_NEEDING_DB.has(command)) {
    return parseDbEnv(merged).databaseUrl;
  }
  return merged.DATABASE_URL ?? "";
}
