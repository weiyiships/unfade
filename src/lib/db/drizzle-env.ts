type DrizzleEnvInput = {
  /** Project root; `.env.local` is read from here. */
  cwd: string;
  /** The real environment (shell, CI, Vercel). */
  env: Record<string, string | undefined>;
  /** `process.argv` of the drizzle-kit process; argv[2] is the command. */
  argv: readonly string[];
};

/** The `dbCredentials.url` for drizzle.config.ts. */
export function resolveDrizzleDatabaseUrl({ env }: DrizzleEnvInput): string {
  return env.DATABASE_URL ?? "";
}
