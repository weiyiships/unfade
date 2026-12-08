/** How long visitor photos, restorations, and uploads are kept (PRD FR-6). */
export const VISITOR_RETENTION_MS = 24 * 60 * 60 * 1000;

/** Visitor data created before this moment is deleted (#18). */
export function retentionCutoff(now: Date): Date {
  return new Date(now.getTime() - VISITOR_RETENTION_MS);
}

/**
 * Blobs that no row points to and were uploaded before `cutoff`. Newer blobs
 * are kept, so an upload whose photo row is still being saved is never lost.
 */
export function staleUnreferenced<B extends { url: string; uploadedAt: Date }>(
  blobs: readonly B[],
  referencedUrls: ReadonlySet<string>,
  cutoff: Date,
): B[] {
  return blobs.filter(
    (blob) =>
      blob.uploadedAt.getTime() < cutoff.getTime() &&
      !referencedUrls.has(blob.url),
  );
}
