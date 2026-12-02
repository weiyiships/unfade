import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { parseDbEnv } from "./db-env";

// drizzle-kit loads only `.env`, but our setup puts DATABASE_URL in
// `.env.local` (`vercel env pull`, .env.example). Read it here, with Next.js
// precedence: real environment > .env.local > .env.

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
  const dotEnv = readEnvFile(join(cwd, ".env"));
  const envLocal = readEnvFile(join(cwd, ".env.local"));
  const merged = { ...dotEnv, ...envLocal, ...realEnv(env, dotEnv) };

  const command = argv[2];
  if (command !== undefined && COMMANDS_NEEDING_DB.has(command)) {
    return parseDbEnv(merged).databaseUrl;
  }
  return merged.DATABASE_URL ?? "";
}

function readEnvFile(path: string): Record<string, string | undefined> {
  return existsSync(path) ? parseEnv(readFileSync(path, "utf8")) : {};
}

/**
 * drizzle-kit has already copied `.env` into process.env (without override),
 * so a value equal to the `.env` one came from that file, not the shell.
 * Drop those so `.env.local` can win. A shell var set to exactly the `.env`
 * value is treated as `.env`, which changes nothing unless `.env.local` also
 * sets it.
 */
function realEnv(
  env: Record<string, string | undefined>,
  dotEnv: Record<string, string | undefined>,
) {
  return Object.fromEntries(
    Object.entries(env).filter(([key, value]) => value !== dotEnv[key]),
  );
}
