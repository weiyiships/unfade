import "server-only";
import { createHmac } from "node:crypto";
import type { Owner } from "@/lib/db/ownership";
import { parseSessionEnv } from "@/lib/session/session-env";

/**
 * The client's IP. Vercel sets `x-vercel-forwarded-for` itself and, unlike
 * `x-forwarded-for`, a proxy in front of Vercel can't overwrite it (Vercel
 * request-headers docs). Outside Vercel there is no such header, and every
 * request shares the "unknown" bucket.
 */
export function clientIp(headers: Headers): string {
  const first = headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
  return first || "unknown";
}

/**
 * HMAC-SHA256 of a rate-limit key, so `rate_limits` never holds an IP, user
 * id, or email (PRD §8). Read per call so a rotated secret takes effect.
 */
export function rateLimitKey(raw: string): string {
  const { secret } = parseSessionEnv(process.env);
  return createHmac("sha256", secret).update(raw).digest("hex");
}

/** Users by account; visitors by IP, since a visitor can drop the cookie. */
export function restorationLimitKey(owner: Owner, headers: Headers): string {
  return rateLimitKey(
    owner.kind === "user"
      ? `restorations:user:${owner.userId}`
      : `restorations:ip:${clientIp(headers)}`,
  );
}

export function loginLimitKey(email: string): string {
  return rateLimitKey(`login:email:${email.trim().toLowerCase()}`);
}
