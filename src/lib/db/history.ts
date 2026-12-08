import { and, desc, eq } from "drizzle-orm";
import type { RestorationOptions } from "@/lib/validation/restoration-options";
import { InvalidStoredOptionsError, parseStoredOptions } from "./restorations";
import { photos, restorations } from "./schema";
import type { DbClient } from "./types";

/** One finished restoration on the "My photos" page (FR-6, #16). */
export type HistoryEntry = {
  id: string;
  photoId: string;
  /** Null if the stored options fail validation; the row is still listed. */
  options: RestorationOptions | null;
  createdAt: Date;
  /** The original photo's size, so the thumbnail box doesn't jump. */
  width: number;
  height: number;
};

function optionsOrNull(json: unknown): RestorationOptions | null {
  try {
    return parseStoredOptions(json);
  } catch (error) {
    if (error instanceof InvalidStoredOptionsError) return null;
    throw error;
  }
}

/**
 * A user's succeeded restorations, newest first. It takes a user id, not an
 * Owner: visitors have no history (FR-6), and their photos have a null
 * user_id, so they never match. Returns no stored URLs or file names.
 */
export async function listUserRestorations(
  db: DbClient,
  userId: string,
): Promise<HistoryEntry[]> {
  const rows = await db
    .select({
      id: restorations.id,
      photoId: restorations.photoId,
      optionsJson: restorations.optionsJson,
      createdAt: restorations.createdAt,
      width: photos.width,
      height: photos.height,
    })
    .from(restorations)
    .innerJoin(photos, eq(photos.id, restorations.photoId))
    .where(and(eq(photos.userId, userId), eq(restorations.status, "succeeded")))
    .orderBy(desc(restorations.createdAt), desc(restorations.id));

  return rows.map(({ optionsJson, ...row }) => ({
    ...row,
    options: optionsOrNull(optionsJson),
  }));
}
