import "server-only";
import { compare, hash } from "bcryptjs";

/** CLAUDE.md stack: bcryptjs, cost 12. */
export const BCRYPT_COST = 12;

/**
 * A real cost-12 hash, checked when no account has the email so an unknown
 * email takes as long as a wrong password. `logIn` fails an unknown email
 * whatever this returns.
 */
export const DUMMY_HASH =
  "$2b$12$z7l71ds7vyimEX4ML1aHsOlCYnMXxvNPYN6PhCmgVz1UNYrcrxON6";

export function hashPassword(password: string): Promise<string> {
  return hash(password, BCRYPT_COST);
}

/** False for a wrong password or an unreadable hash; never throws. */
export async function verifyPassword(
  password: string,
  passwordHash: string,
): Promise<boolean> {
  try {
    return await compare(password, passwordHash);
  } catch {
    return false;
  }
}
