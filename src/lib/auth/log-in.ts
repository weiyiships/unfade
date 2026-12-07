import "server-only";
import type { DbClient } from "@/lib/db/types";
import { findUserByEmail } from "@/lib/db/users";
import { beginLoginAttempt, loginSucceeded } from "@/lib/rate-limit/login";
import { DUMMY_HASH, verifyPassword } from "./password";
import { type PublicUser, toPublicUser } from "./public-user";

export type LogInResult =
  | { ok: true; user: PublicUser }
  | { ok: false; code: "invalid_credentials" }
  | { ok: false; code: "rate_limited"; retryAfterSeconds: number };

/**
 * Checks an email and password (FR-7). The rate-limit slot is taken before
 * bcrypt runs, and given back only on success, so at most 5 failures per
 * email per 15 minutes reach the password check (#19). An unknown email
 * still runs bcrypt against DUMMY_HASH and fails like a wrong password.
 */
export async function logIn(
  db: DbClient,
  input: { email: string; password: string },
): Promise<LogInResult> {
  const attempt = await beginLoginAttempt(db, input.email);
  if (!attempt.ok) {
    return {
      ok: false,
      code: "rate_limited",
      retryAfterSeconds: attempt.retryAfterSeconds,
    };
  }

  const user = await findUserByEmail(db, input.email);
  const matches = await verifyPassword(
    input.password,
    user?.passwordHash ?? DUMMY_HASH,
  );
  if (!user || !matches) return { ok: false, code: "invalid_credentials" };

  await loginSucceeded(db, attempt.attempt);
  return { ok: true, user: toPublicUser(user) };
}
