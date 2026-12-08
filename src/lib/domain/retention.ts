/** How long visitor photos, restorations, and uploads are kept (PRD FR-6). */
export const VISITOR_RETENTION_MS = 24 * 60 * 60 * 1000;

/** Visitor data created before this moment is deleted (#18). */
export function retentionCutoff(now: Date): Date {
  return new Date(now.getTime() - VISITOR_RETENTION_MS);
}

/** True if the blob was uploaded before `cutoff`. */
export function uploadedBefore(
  blob: { uploadedAt: Date },
  cutoff: Date,
): boolean {
  return blob.uploadedAt.getTime() < cutoff.getTime();
}

/**
 * What identifies a stored blob: its pathname in the store, such as
 * `originals/<uuid>.jpg`. Host, query, and fragment are ignored, so a URL a
 * listing returns and the one a row saved match even if their form differs.
 */
export function storedPathname(url: string): string {
  return new URL(url).pathname.slice(1);
}

/**
 * Blobs that no row points to and were uploaded before `cutoff`. Newer blobs
 * are kept, so an upload whose photo row is still being saved is never lost.
 * `referencedPathnames` holds `storedPathname` values.
 */
export function staleUnreferenced<B extends { url: string; uploadedAt: Date }>(
  blobs: readonly B[],
  referencedPathnames: ReadonlySet<string>,
  cutoff: Date,
): B[] {
  return blobs.filter(
    (blob) =>
      uploadedBefore(blob, cutoff) &&
      !referencedPathnames.has(storedPathname(blob.url)),
  );
}
