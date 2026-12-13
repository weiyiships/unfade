import { and, asc, eq, isNotNull } from "drizzle-orm";
import type { RestorationOptions } from "@/lib/validation/restoration-options";
import { findOwnedPhoto, type Owner } from "./ownership";
import { parseStoredOptionsOrNull } from "./restorations";
import { restorations } from "./schema";
import type { DbClient } from "./types";

/** One succeeded result of a photo, for the workspace history (#75). */
export type PhotoResult = {
  id: string;
  /** Null if the stored options fail validation; the result is still listed. */
  options: RestorationOptions | null;
  createdAt: Date;
};

/**
 * The photo's succeeded results, oldest first, or null when `owner` doesn't
 * own the photo (missing and someone else's look the same, decision 7).
 * Returns no stored URLs.
 */
export async function listOwnedPhotoResults(
  db: DbClient,
  photoId: string,
  owner: Owner,
): Promise<PhotoResult[] | null> {
  const photo = await findOwnedPhoto(db, photoId, owner);
  if (!photo) return null;
  const rows = await db
    .select({
      id: restorations.id,
      optionsJson: restorations.optionsJson,
      createdAt: restorations.createdAt,
    })
    .from(restorations)
    .where(
      and(
        eq(restorations.photoId, photo.id),
        eq(restorations.status, "succeeded"),
        isNotNull(restorations.resultUrl),
      ),
    )
    .orderBy(asc(restorations.createdAt), asc(restorations.id));
  return rows.map(({ optionsJson, ...row }) => ({
    ...row,
    options: parseStoredOptionsOrNull(optionsJson),
  }));
}
