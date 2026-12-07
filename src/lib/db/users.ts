import { eq, sql } from "drizzle-orm";
import { PG, pgErrorCodeOf } from "./pg-error";
import { users } from "./schema";
import type { DbClient } from "./types";

export type User = typeof users.$inferSelect;

/** Signup hit the unique index on lower(email). Names no email. */
export class EmailTakenError extends Error {
  constructor() {
    super("An account with this email already exists");
    this.name = "EmailTakenError";
  }
}

/**
 * Creates a user. The unique index decides, so two simultaneous signups with
 * one email can't both succeed. Throws EmailTakenError for a taken email.
 */
export async function insertUser(
  db: DbClient,
  input: { name: string; email: string; passwordHash: string },
): Promise<User> {
  let rows: User[];
  try {
    rows = await db.insert(users).values(input).returning();
  } catch (error) {
    if (pgErrorCodeOf(error) === PG.uniqueViolation) {
      throw new EmailTakenError();
    }
    throw error;
  }
  const [user] = rows;
  if (!user) throw new Error("Insert returned no user");
  return user;
}

/** The user with this email, ignoring case (uses users_email_lower_idx). */
export async function findUserByEmail(
  db: DbClient,
  email: string,
): Promise<User | null> {
  const [user] = await db
    .select()
    .from(users)
    .where(eq(sql`lower(${users.email})`, email.toLowerCase()))
    .limit(1);
  return user ?? null;
}
