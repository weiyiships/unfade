import type { DbClient } from "@/lib/db/types";
import {
  deleteVisitorPhotos,
  findExpiredVisitorPhotos,
  findStoredPathnames,
} from "@/lib/db/visitor-cleanup";
import {
  retentionCutoff,
  staleUnreferenced,
  storedPathname,
  uploadedBefore,
} from "@/lib/domain/retention";
import type {
  ImageStore,
  ListedImage,
  StoredFolder,
} from "@/lib/storage/image-store";

export type CleanupReport = {
  photosDeleted: number;
  /** Originals and results of the deleted photos. */
  blobsDeleted: number;
  /** Old blobs no row pointed to (abandoned uploads, stray results). */
  leftoversDeleted: number;
  /** True when the per-run limit was hit; the next run continues. */
  more: boolean;
};

const BATCH_SIZE = 100;
const MAX_PHOTOS_PER_RUN = 1000;
/** Listed blobs checked against the database per query. */
const LEFTOVER_CHUNK = 500;
const FOLDERS: readonly StoredFolder[] = ["originals/", "results/"];

/**
 * The daily visitor cleanup (FR-6, CLAUDE.md decision 7, #18). Safe to run
 * again at any point: every step re-reads what is left.
 *
 * 1. Visitor photos older than 24 hours: per batch, delete the blobs first,
 *    then the rows (restorations go by cascade). If deleting blobs fails, the
 *    rows stay, so the next run finds the photo again.
 * 2. Leftovers: blobs under originals/ and results/ older than 24 hours that
 *    no row points to. That covers uploads that never became a photo, and a
 *    result copied in just as its restoration was deleted.
 */
export async function cleanupVisitorData({
  db,
  store,
  now,
  batchSize = BATCH_SIZE,
  maxPhotos = MAX_PHOTOS_PER_RUN,
}: {
  db: DbClient;
  store: ImageStore;
  now: Date;
  batchSize?: number;
  maxPhotos?: number;
}): Promise<CleanupReport> {
  const cutoff = retentionCutoff(now);
  const report: CleanupReport = {
    photosDeleted: 0,
    blobsDeleted: 0,
    leftoversDeleted: 0,
    more: false,
  };

  // Counts photos attempted, not deleted, so the loop always ends.
  let attempted = 0;
  while (attempted < maxPhotos) {
    const take = Math.min(batchSize, maxPhotos - attempted);
    const batch = await findExpiredVisitorPhotos(db, cutoff, take);
    if (batch.length === 0) break;
    attempted += batch.length;
    const blobs = batch.flatMap((p) => [p.originalUrl, ...p.resultUrls]);
    await store.delete(blobs);
    report.blobsDeleted += blobs.length;
    report.photosDeleted += await deleteVisitorPhotos(
      db,
      batch.map((p) => p.photoId),
    );
    if (batch.length < take) break;
  }
  if (attempted >= maxPhotos) {
    report.more = (await findExpiredVisitorPhotos(db, cutoff, 1)).length > 0;
  }

  for (const folder of FOLDERS) {
    report.leftoversDeleted += await deleteLeftovers(db, store, folder, cutoff);
  }
  return report;
}

async function deleteLeftovers(
  db: DbClient,
  store: ImageStore,
  folder: StoredFolder,
  cutoff: Date,
): Promise<number> {
  let deleted = 0;
  let pending: ListedImage[] = [];

  const flush = async () => {
    const chunk = pending;
    pending = [];
    // Matched by pathname, so a URL listed in another form than the one a
    // row saved never makes an account user's blob look like a leftover.
    const referenced = await findStoredPathnames(
      db,
      chunk.map((b) => storedPathname(b.url)),
    );
    const stale = staleUnreferenced(chunk, referenced, cutoff).map(
      (b) => b.url,
    );
    await store.delete(stale);
    deleted += stale.length;
  };

  for await (const blob of store.list(folder)) {
    // Recent blobs can't be leftovers yet, so don't query the database for them.
    if (!uploadedBefore(blob, cutoff)) continue;
    pending.push(blob);
    if (pending.length >= LEFTOVER_CHUNK) await flush();
  }
  if (pending.length > 0) await flush();
  return deleted;
}
