import {
  and,
  asc,
  inArray,
  isNotNull,
  isNull,
  lt,
  type SQLWrapper,
  sql,
} from "drizzle-orm";
import { photos, restorations } from "./schema";
import type { DbClient } from "./types";

/** A visitor photo past retention, with every stored image it owns (#18). */
export type ExpiredVisitorPhoto = {
  photoId: string;
  originalUrl: string;
  resultUrls: string[];
};

// Visitor photos are exactly the ones with no account owner (the
// photos_exactly_one_owner check). Every query here repeats this condition,
// so the cleanup can never reach an account user's photo (FR-6).
const isVisitorPhoto = isNull(photos.userId);

/**
 * Up to `limit` visitor photos created before `cutoff`, oldest first (served
 * by photos_user_id_created_at_idx), with the result URLs of their restorations.
 */
export async function findExpiredVisitorPhotos(
  db: DbClient,
  cutoff: Date,
  limit: number,
): Promise<ExpiredVisitorPhoto[]> {
  const expired = await db
    .select({ photoId: photos.id, originalUrl: photos.originalUrl })
    .from(photos)
    .where(and(isVisitorPhoto, lt(photos.createdAt, cutoff)))
    .orderBy(asc(photos.createdAt), asc(photos.id))
    .limit(limit);
  if (expired.length === 0) return [];

  const results = await db
    .select({
      photoId: restorations.photoId,
      resultUrl: restorations.resultUrl,
    })
    .from(restorations)
    .where(
      and(
        inArray(
          restorations.photoId,
          expired.map((p) => p.photoId),
        ),
        isNotNull(restorations.resultUrl),
      ),
    );

  return expired.map((photo) => ({
    ...photo,
    resultUrls: results
      .filter((r) => r.photoId === photo.photoId)
      .flatMap((r) => (r.resultUrl ? [r.resultUrl] : [])),
  }));
}

/**
 * Deletes these photos if they are visitor photos; their restorations go by
 * cascade. Account photos in the list are left alone. Returns how many went.
 */
export async function deleteVisitorPhotos(
  db: DbClient,
  photoIds: readonly string[],
): Promise<number> {
  if (photoIds.length === 0) return 0;
  const deleted = await db
    .delete(photos)
    .where(and(isVisitorPhoto, inArray(photos.id, [...photoIds])))
    .returning({ id: photos.id });
  return deleted.length;
}

/**
 * The pathname of a stored URL, in SQL: everything after the host, without
 * query or fragment. Matches `storedPathname` in the domain for the URLs the
 * app stores (`originals/<uuid>.<ext>`, `results/<id>.<ext>`).
 */
const pathnameOf = (column: SQLWrapper) =>
  sql<string>`substring(${column} from '^[^:/?#]+://[^/?#]*/([^?#]*)')`;

/**
 * Which of these blob pathnames a photo or restoration row still points to.
 * Compared by pathname, not the full URL, so an account user's blob is never
 * taken for a leftover because a listing returns its URL in another form.
 * No index serves this; at this app's scale (PRD §8) a scan per chunk is fine.
 */
export async function findStoredPathnames(
  db: DbClient,
  pathnames: readonly string[],
): Promise<Set<string>> {
  if (pathnames.length === 0) return new Set();
  const list = [...pathnames];
  const originalPath = pathnameOf(photos.originalUrl);
  const resultPath = pathnameOf(restorations.resultUrl);
  const [originals, results] = await Promise.all([
    db
      .select({ path: originalPath })
      .from(photos)
      .where(inArray(originalPath, list)),
    db
      .select({ path: resultPath })
      .from(restorations)
      .where(inArray(resultPath, list)),
  ]);
  return new Set(
    [...originals, ...results].flatMap((row) => (row.path ? [row.path] : [])),
  );
}
