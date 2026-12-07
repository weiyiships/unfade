/** Postgres error codes the schema tests assert on. */
export const PG = {
  uniqueViolation: "23505",
  notNullViolation: "23502",
  foreignKeyViolation: "23503",
  checkViolation: "23514",
  invalidTextRepresentation: "22P02",
} as const;

/** The Postgres error code on a thrown error (Drizzle wraps it in `cause`), or "unknown". */
export function pgErrorCodeOf(error: unknown): string {
  const cause = (error as { cause?: { code?: string } } | null)?.cause;
  return cause?.code ?? (error as { code?: string } | null)?.code ?? "unknown";
}

/** Resolves to the Postgres error code a failed query raised, or null if it succeeded. */
export async function pgErrorCode(query: PromiseLike<unknown>) {
  try {
    await query;
    return null;
  } catch (error) {
    return pgErrorCodeOf(error);
  }
}
