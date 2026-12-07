import "server-only";
import {
  consumeRateLimit,
  type RateLimitResult,
  refundRateLimit,
} from "@/lib/db/rate-limits";
import type { DbClient } from "@/lib/db/types";
import { loginLimitKey } from "./keys";

export type LoginAttempt = { keyHash: string; at: Date };

/**
 * FR-7: at most 5 failed logins per email per 15 minutes. Call before the
 * (slow) password check: the slot is taken up front, so parallel guesses
 * can't all pass a "check, then record the failure" gap. Call
 * `loginSucceeded` after a correct password so only failures count.
 * Wired into the login route by #15.
 */
export async function beginLoginAttempt(
  db: DbClient,
  email: string,
  now: Date = new Date(),
): Promise<
  { ok: true; attempt: LoginAttempt } | Extract<RateLimitResult, { ok: false }>
> {
  const keyHash = loginLimitKey(email);
  const result = await consumeRateLimit(db, "login", keyHash, now);
  return result.ok ? { ok: true, attempt: { keyHash, at: now } } : result;
}

export function loginSucceeded(
  db: DbClient,
  attempt: LoginAttempt,
): Promise<void> {
  return refundRateLimit(db, "login", attempt.keyHash, attempt.at);
}
