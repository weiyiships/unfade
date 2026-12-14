import { type Owner, ownerColumns } from "./ownership";
import { PG, pgErrorCodeOf } from "./pg-error";
import { photos } from "./schema";
import type { DbClient, Photo } from "./types";

export type NewPhoto = {
  originalUrl: string;
  fileName: string;
  width: number;
  height: number;
};

/**
 * Inserts a photo owned by `owner`. A stored image that is already a photo
 * (unique `original_url`, #8) is reported, not thrown.
 */
export async function insertPhoto(
  db: DbClient,
  owner: Owner,
  values: NewPhoto,
): Promise<{ ok: true; photo: Photo } | { ok: false; reason: "duplicate" }> {
  try {
    const [photo] = await db
      .insert(photos)
      .values({ ...values, ...ownerColumns(owner) })
      .returning();
    return { ok: true, photo };
  } catch (error) {
    if (pgErrorCodeOf(error) === PG.uniqueViolation) {
      return { ok: false, reason: "duplicate" };
    }
    throw error;
  }
}
