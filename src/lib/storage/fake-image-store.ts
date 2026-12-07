import type { ImageStore, StoredImage } from "./image-store";

/** In-memory store for tests and e2e runs (IMAGE_STORE=fake). */
export class FakeImageStore implements ImageStore {
  private readonly images = new Map<
    string,
    { bytes: Uint8Array; contentType: string }
  >();

  put(storedUrl: string, bytes: Uint8Array, contentType: string): void {
    this.images.set(storedUrl, { bytes, contentType });
  }

  async read(storedUrl: string): Promise<StoredImage | null> {
    const image = this.images.get(storedUrl);
    if (!image) return null;
    return {
      body: new Blob([new Uint8Array(image.bytes)]).stream(),
      contentType: image.contentType,
    };
  }
}
