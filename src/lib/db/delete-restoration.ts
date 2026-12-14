import { and, eq, inArray, ne, notExists, sql } from "drizzle-orm";
import { type Owner, ownedBy } from "./ownership";
import { photos, restorations } from "./schema";
import type { DbClient } from "./types";

export type DeletedRestoration = {
  /** The result blob (if any) and, when the photo went too, its original. */
  storedUrls: string[];
  photoDeleted: boolean;
};

/**
 * Deletes a restoration `owner` owns (FR-6, #17), and its photo when no other
 * restoration of it is queued, processing, or succeeded. Failed ones have no
 * result, so they go with the photo by cascade. Returns the stored URLs the
 * caller must delete, or null for a missing or someone else's restoration.
 *
 * Two statements, each committed on its own (neon-http has no interactive
 * transactions). The photo delete re-checks for live restorations in the same
 * statement, so when two of a photo's restorations are deleted at once, the
 * request that runs second always removes the photo.
 */
export async function deleteOwnedRestoration(
  db: DbClient,
  restorationId: string,
  owner: Owner,
): Promise<DeletedRestoration | null> {
  const [restoration] = await db
    .delete(restorations)
    .where(
      and(
        eq(restorations.id, restorationId),
        inArray(
          restorations.photoId,
          db.select({ id: photos.id }).from(photos).where(ownedBy(owner)),
        ),
      ),
    )
    .returning({
      photoId: restorations.photoId,
      resultUrl: restorations.resultUrl,
    });
  if (!restoration) return null;

  const [photo] = await db
    .delete(photos)
    .where(
      and(
        eq(photos.id, restoration.photoId),
        notExists(
          db
            .select({ one: sql`1` })
            .from(restorations)
            .where(
              and(
                eq(restorations.photoId, photos.id),
                ne(restorations.status, "failed"),
              ),
            ),
        ),
      ),
    )
    .returning({ originalUrl: photos.originalUrl });

  const storedUrls = [
    ...(restoration.resultUrl ? [restoration.resultUrl] : []),
    ...(photo ? [photo.originalUrl] : []),
  ];
  return { storedUrls, photoDeleted: Boolean(photo) };
}
