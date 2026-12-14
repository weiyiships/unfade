import "server-only";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";

// Vercel asks for letters and digits only, at least 16 random characters.
const cronEnvSchema = z.object({
  CRON_SECRET: z.string().regex(/^[A-Za-z0-9]{16,}$/),
});

export type CronAuth =
  { ok: true } | { ok: false; reason: "unauthorized" | "not_configured" };

/**
 * Checks the `Authorization` header Vercel Cron sends, `Bearer <CRON_SECRET>`
 * (#18). Without a valid CRON_SECRET nobody is let in, so a misconfigured
 * server never runs the delete job for whoever calls it.
 */
export function checkCronAuth(
  authorization: string | null,
  env: Record<string, string | undefined>,
): CronAuth {
  const parsed = cronEnvSchema.safeParse(env);
  if (!parsed.success) return { ok: false, reason: "not_configured" };

  const expected = Buffer.from(`Bearer ${parsed.data.CRON_SECRET}`);
  const actual = Buffer.from(authorization ?? "");
  // timingSafeEqual needs equal lengths; the length alone reveals nothing
  // useful, because the secret's length is fixed per deployment.
  const ok =
    actual.length === expected.length && timingSafeEqual(actual, expected);
  return ok ? { ok: true } : { ok: false, reason: "unauthorized" };
}
