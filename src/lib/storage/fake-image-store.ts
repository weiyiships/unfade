import type {
  ImageStore,
  ListedImage,
  StoredFolder,
  StoredImage,
  StoredImageInfo,
} from "./image-store";

const FAKE_ORIGIN = "https://fake-store.test/";

/** In-memory store for tests and e2e runs (IMAGE_STORE=fake). */
export class FakeImageStore implements ImageStore {
  private readonly images = new Map<
    string,
    { bytes: Uint8Array; contentType: string; uploadedAt: Date }
  >();

  /**
   * Test setup: puts bytes at an exact stored URL. `uploadedAt` defaults to
   * now; pass an older date to test the visitor cleanup (#18).
   */
  seed(
    storedUrl: string,
    bytes: Uint8Array,
    contentType: string,
    uploadedAt: Date = new Date(),
  ): void {
    this.images.set(storedUrl, { bytes, contentType, uploadedAt });
  }

  async read(storedUrl: string): Promise<StoredImage | null> {
    const image = this.images.get(storedUrl);
    if (!image) return null;
    return {
      body: new Blob([new Uint8Array(image.bytes)]).stream(),
      contentType: image.contentType,
    };
  }

  async put(
    key: string,
    body: ReadableStream<Uint8Array>,
    contentType: string,
  ): Promise<string> {
    const storedUrl = new URL(key, FAKE_ORIGIN).href;
    const bytes = new Uint8Array(await new Response(body).arrayBuffer());
    this.seed(storedUrl, bytes, contentType);
    return storedUrl;
  }

  async stat(pathname: string): Promise<StoredImageInfo | null> {
    const url = new URL(pathname, FAKE_ORIGIN).href;
    const image = this.images.get(url);
    if (!image) return null;
    return {
      url,
      size: image.bytes.byteLength,
      contentType: image.contentType,
    };
  }

  async providerUrl(storedUrl: string): Promise<string> {
    const url = new URL(storedUrl);
    url.searchParams.set("fake-provider-access", "1");
    return url.href;
  }

  async *list(prefix: StoredFolder): AsyncIterable<ListedImage> {
    // Copied first, so deleting while iterating is safe.
    for (const [url, image] of [...this.images]) {
      if (new URL(url).pathname.slice(1).startsWith(prefix)) {
        yield { url, uploadedAt: image.uploadedAt };
      }
    }
  }

  async delete(storedUrls: readonly string[]): Promise<void> {
    for (const url of storedUrls) this.images.delete(url);
  }
}
