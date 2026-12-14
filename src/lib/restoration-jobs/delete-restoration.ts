import { deleteOwnedRestoration } from "@/lib/db/delete-restoration";
import type { Owner } from "@/lib/db/ownership";
import type { DbClient } from "@/lib/db/types";
import type { ImageStore } from "@/lib/storage/image-store";

export type DeleteResult = { ok: true } | { ok: false; code: "not_found" };

/**
 * Deletes a restoration the owner owns, with its stored images (FR-6, #17).
 *
 * Rows go first, then blobs. If deleting the blobs fails, nothing points to
 * them any more, so the daily cleanup (#18) removes them, and the user never
 * sees an entry whose images are gone. The error still reaches the caller.
 */
export async function deleteRestoration({
  db,
  store,
  owner,
  restorationId,
}: {
  db: DbClient;
  store: ImageStore;
  owner: Owner;
  restorationId: string;
}): Promise<DeleteResult> {
  const deleted = await deleteOwnedRestoration(db, restorationId, owner);
  if (!deleted) return { ok: false, code: "not_found" };
  if (deleted.storedUrls.length > 0) await store.delete(deleted.storedUrls);
  return { ok: true };
}
