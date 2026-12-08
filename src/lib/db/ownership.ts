import { and, eq, type SQL } from "drizzle-orm";
import { photos, restorations } from "./schema";
import type { DbClient, Photo, Restoration } from "./types";

/** Who a request acts for (CLAUDE.md decision 7). */
export type Owner =
  { kind: "user"; userId: string } | { kind: "visitor"; visitorId: string };

/** Insert values that make `owner` the photo's only owner. */
export function ownerColumns(owner: Owner): {
  userId: string | null;
  visitorSessionId: string | null;
} {
  return owner.kind === "user"
    ? { userId: owner.userId, visitorSessionId: null }
    : { userId: null, visitorSessionId: owner.visitorId };
}

/** The condition that `owner` owns the row in `photos`. */
export function ownedBy(owner: Owner): SQL {
  return owner.kind === "user"
    ? eq(photos.userId, owner.userId)
    : eq(photos.visitorSessionId, owner.visitorId);
}

/**
 * The photo if `owner` owns it, otherwise null. A missing photo and someone
 * else's photo look the same, so callers can't reveal which ids exist.
 */
export async function findOwnedPhoto(
  db: DbClient,
  photoId: string,
  owner: Owner,
): Promise<Photo | null> {
  const [photo] = await db
    .select()
    .from(photos)
    .where(and(eq(photos.id, photoId), ownedBy(owner)))
    .limit(1);
  return photo ?? null;
}

/** The restoration and its photo if `owner` owns the photo, otherwise null. */
export async function findOwnedRestoration(
  db: DbClient,
  restorationId: string,
  owner: Owner,
): Promise<{ restoration: Restoration; photo: Photo } | null> {
  const [row] = await db
    .select({ restoration: restorations, photo: photos })
    .from(restorations)
    .innerJoin(photos, eq(photos.id, restorations.photoId))
    .where(and(eq(restorations.id, restorationId), ownedBy(owner)))
    .limit(1);
  return row ?? null;
}
