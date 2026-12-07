export type StoredImage = {
  body: ReadableStream<Uint8Array>;
  contentType: string;
};

/**
 * Private image storage. The app keeps the stored URL in Postgres and never
 * sends it to the client (CLAUDE.md decisions 5 and 7). The Vercel Blob
 * implementation lands with #8.
 */
export interface ImageStore {
  /** The image at `storedUrl`, or null if it no longer exists. */
  read(storedUrl: string): Promise<StoredImage | null>;
  /**
   * Stores an image under `key` (for example `results/<restorationId>.png`)
   * and returns its stored URL. Keys never contain file names.
   */
  put(
    key: string,
    body: ReadableStream<Uint8Array>,
    contentType: string,
  ): Promise<string>;
  /**
   * A short-lived URL the restoration provider can fetch for a private image.
   * Server-to-provider only: never send it to the client or log it.
   */
  providerUrl(storedUrl: string): Promise<string>;
}
