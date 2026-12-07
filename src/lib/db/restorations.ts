import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import {
  type RestorationOptions,
  type RestorationOptionsInput,
  restorationOptionsSchema,
} from "@/lib/validation/restoration-options";
import * as schema from "./schema";

/** Any Drizzle Postgres database with our schema: Neon in the app, PGlite in tests. */
export type DbClient = PgDatabase<PgQueryResultHKT, typeof schema>;

export type Restoration = typeof schema.restorations.$inferSelect;

/** A row's options_json failed validation; never pass it on to a provider. */
export class InvalidStoredOptionsError extends Error {
  constructor() {
    super("Stored restoration options are invalid");
    this.name = "InvalidStoredOptionsError";
  }
}

/**
 * Creates a `queued` restoration (PRD FR-3: options are saved with the result).
 * Options are parsed here too, so only canonical JSON with defaults applied is
 * written. Throws the ZodError if they are invalid.
 */
export async function insertQueuedRestoration(
  db: DbClient,
  input: { photoId: string; options: RestorationOptionsInput },
): Promise<Restoration> {
  const options = restorationOptionsSchema.parse(input.options);
  const [row] = await db
    .insert(schema.restorations)
    .values({ photoId: input.photoId, optionsJson: options })
    .returning();
  if (!row) throw new Error("Insert returned no restoration");
  return row;
}

/** Re-validates options read from `options_json` instead of trusting the column type. */
export function parseStoredOptions(json: unknown): RestorationOptions {
  const result = restorationOptionsSchema.safeParse(json);
  if (!result.success) throw new InvalidStoredOptionsError();
  return result.data;
}
