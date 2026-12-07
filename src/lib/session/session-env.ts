import "server-only";
import { z } from "zod";

const MISSING =
  "SESSION_SECRET is not set. Generate one with `openssl rand -base64 48` and add it to .env.local.";
const TOO_SHORT = "SESSION_SECRET must be at least 32 characters.";

const sessionEnvSchema = z.object({
  SESSION_SECRET: z
    .string({ error: MISSING })
    .min(1, { error: MISSING })
    .min(32, { error: TOO_SHORT }),
});

/** The HMAC key for session cookies. Messages never include the secret. */
export function parseSessionEnv(env: Record<string, string | undefined>): {
  secret: Uint8Array;
} {
  const parsed = sessionEnvSchema.safeParse(env);
  if (!parsed.success) throw new Error(parsed.error.issues[0].message);
  return { secret: new TextEncoder().encode(parsed.data.SESSION_SECRET) };
}
