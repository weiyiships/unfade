import { z } from "zod";

// No "server-only" here: drizzle.config.ts runs outside Next.js and needs the
// same validation. This module only parses the env object it is given.

const MISSING =
  "DATABASE_URL is not set. Run `vercel env pull` or copy .env.example to .env.local.";
const NOT_POSTGRES = "DATABASE_URL must be a postgres:// or postgresql:// URL.";

const dbEnvSchema = z.object({
  DATABASE_URL: z
    .string({ error: MISSING })
    .min(1, { error: MISSING })
    .regex(/^postgres(ql)?:\/\//, { error: NOT_POSTGRES }),
});

export function parseDbEnv(env: Record<string, string | undefined>) {
  const parsed = dbEnvSchema.safeParse(env);
  if (!parsed.success) throw new Error(parsed.error.issues[0].message);
  return { databaseUrl: parsed.data.DATABASE_URL };
}
