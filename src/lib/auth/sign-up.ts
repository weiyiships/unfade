import "server-only";
import type { DbClient } from "@/lib/db/types";
import { EmailTakenError, insertUser } from "@/lib/db/users";
import { hashPassword } from "./password";
import { type PublicUser, toPublicUser } from "./public-user";

/** Creates an account (FR-7). Input must already match `signupSchema`. */
export async function signUp(
  db: DbClient,
  input: { name: string; email: string; password: string },
): Promise<
  { ok: true; user: PublicUser } | { ok: false; code: "email_taken" }
> {
  const passwordHash = await hashPassword(input.password);
  try {
    const user = await insertUser(db, {
      name: input.name,
      email: input.email,
      passwordHash,
    });
    return { ok: true, user: toPublicUser(user) };
  } catch (error) {
    if (error instanceof EmailTakenError)
      return { ok: false, code: "email_taken" };
    throw error;
  }
}
