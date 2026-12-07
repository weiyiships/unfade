export type StoredImage = {
  body: ReadableStream<Uint8Array>;
  contentType: string;
};

/** What the store knows about an image, without reading its bytes. */
export type StoredImageInfo = {
  url: string;
  size: number;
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
  /**
   * Size, type, and stored URL of the image a browser uploaded to `pathname`
   * (for example `originals/<uuid>.jpg`), or null if nothing is there. Used
   * to re-check an upload server-side before it becomes a photo (#8).
   */
  stat(pathname: string): Promise<StoredImageInfo | null>;
}
