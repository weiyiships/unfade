import "server-only";
import {
  BlobNotFoundError,
  get,
  head,
  issueSignedToken,
  presignUrl,
  put,
} from "@vercel/blob";
import type { ImageStore, StoredImage, StoredImageInfo } from "./image-store";

/** How long the restoration provider may fetch a private original. */
const PROVIDER_URL_TTL_MS = 5 * 60 * 1000;

/**
 * Private Vercel Blob storage (#8, CLAUDE.md decisions 3, 5, and 7).
 * Credentials come from the SDK's defaults: `BLOB_READ_WRITE_TOKEN`, which
 * the Vercel project's Blob store connection sets for every environment.
 */
export class BlobImageStore implements ImageStore {
  async read(storedUrl: string): Promise<StoredImage | null> {
    const result = await get(storedUrl, { access: "private" });
    if (result?.statusCode !== 200) return null;
    return { body: result.stream, contentType: result.blob.contentType };
  }

  async put(
    key: string,
    body: ReadableStream<Uint8Array>,
    contentType: string,
  ): Promise<string> {
    // Overwrite is allowed: keys are ours (e.g. `results/<restorationId>.png`),
    // and a retried poll copies the same result to the same key again.
    // Browser uploads never come through here.
    const blob = await put(key, body, {
      access: "private",
      contentType,
      addRandomSuffix: false,
      allowOverwrite: true,
    });
    return blob.url;
  }

  async stat(pathname: string): Promise<StoredImageInfo | null> {
    try {
      const blob = await head(pathname);
      return { url: blob.url, size: blob.size, contentType: blob.contentType };
    } catch (error) {
      if (error instanceof BlobNotFoundError) return null;
      throw error;
    }
  }

  async providerUrl(storedUrl: string): Promise<string> {
    const pathname = new URL(storedUrl).pathname.slice(1);
    const validUntil = Date.now() + PROVIDER_URL_TTL_MS;
    const token = await issueSignedToken({
      pathname,
      operations: ["get"],
      validUntil,
    });
    const { presignedUrl } = await presignUrl(token, {
      operation: "get",
      pathname,
      access: "private",
      validUntil,
    });
    return presignedUrl;
  }
}
