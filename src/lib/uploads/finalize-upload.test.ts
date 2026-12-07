import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { MAX_UPLOAD_BYTES } from "@/lib/domain/upload-validation";
import type { Owner } from "@/lib/db/ownership";
import { photos } from "@/lib/db/schema";
import { setupTestDb } from "@/lib/db/test-db";
import { FakeImageStore } from "@/lib/storage/fake-image-store";
import { finalizeUpload } from "./finalize-upload";

const testDb = setupTestDb();

const visitor = (): Owner => ({ kind: "visitor", visitorId: randomUUID() });
const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

/** Simulates the browser's direct upload: bytes land in the store, not our DB. */
async function uploaded(
  store: FakeImageStore,
  options: { ext?: string; bytes?: Uint8Array; contentType?: string } = {},
) {
  const pathname = `originals/${randomUUID()}.${options.ext ?? "jpg"}`;
  const bytes = options.bytes ?? jpegBytes;
  await store.put(
    pathname,
    new Blob([new Uint8Array(bytes)]).stream(),
    options.contentType ?? "image/jpeg",
  );
  return pathname;
}

const body = (pathname: string, patch: Record<string, unknown> = {}) => ({
  pathname,
  fileName: "Grandma 1952.jpg",
  width: 1200,
  height: 800,
  ...patch,
});

describe("finalizeUpload", () => {
  it("creates a visitor photo row with the file name and dimensions", async () => {
    const store = new FakeImageStore();
    const owner = visitor();
    const pathname = await uploaded(store);

    const result = await finalizeUpload({
      db: testDb(),
      store,
      owner,
      body: body(pathname),
    });

    expect(result.ok).toBe(true);
    const [photo] = await testDb()
      .select()
      .from(photos)
      .where(eq(photos.id, result.ok ? result.photoId : randomUUID()));
    expect(photo).toMatchObject({
      fileName: "Grandma 1952.jpg",
      width: 1200,
      height: 800,
      userId: null,
      visitorSessionId: owner.kind === "visitor" ? owner.visitorId : "",
      originalUrl: (await store.stat(pathname))?.url,
    });
  });

  it("stores the trimmed file name exactly, even if it looks hostile", async () => {
    const store = new FakeImageStore();
    const pathname = await uploaded(store);
    const fileName = `../../etc/"passwd"; <img src=x>.jpg`;

    const result = await finalizeUpload({
      db: testDb(),
      store,
      owner: visitor(),
      body: body(pathname, { fileName: `  ${fileName}  ` }),
    });

    const [photo] = await testDb()
      .select()
      .from(photos)
      .where(eq(photos.id, result.ok ? result.photoId : randomUUID()));
    expect(photo.fileName).toBe(fileName);
    // The stored location comes from the pathname, never the file name.
    expect(photo.originalUrl).not.toContain("passwd");
  });

  it("rejects a malformed body without touching the store", async () => {
    const result = await finalizeUpload({
      db: testDb(),
      store: new FakeImageStore(),
      owner: visitor(),
      body: { pathname: "originals/../results/x.png", fileName: "a.jpg" },
    });

    expect(result).toEqual({
      ok: false,
      status: 400,
      code: "invalid_upload",
      message: "This upload can't be accepted. Please choose the photo again.",
    });
  });

  it("404s a pathname nothing was uploaded to", async () => {
    const result = await finalizeUpload({
      db: testDb(),
      store: new FakeImageStore(),
      owner: visitor(),
      body: body(`originals/${randomUUID()}.jpg`),
    });

    expect(result).toMatchObject({ ok: false, status: 404, code: "not_found" });
  });

  it("re-checks the stored type, so a GIF the browser mislabeled is refused", async () => {
    const store = new FakeImageStore();
    const pathname = await uploaded(store, { contentType: "image/gif" });

    const result = await finalizeUpload({
      db: testDb(),
      store,
      owner: visitor(),
      body: body(pathname),
    });

    expect(result).toEqual({
      ok: false,
      status: 400,
      code: "unsupported_type",
      message: "Please upload a JPEG, PNG, or WebP photo.",
    });
  });

  it("re-checks the stored size, so a file over 10 MB is refused", async () => {
    const store = new FakeImageStore();
    const pathname = await uploaded(store, {
      bytes: new Uint8Array(MAX_UPLOAD_BYTES + 1),
    });

    const result = await finalizeUpload({
      db: testDb(),
      store,
      owner: visitor(),
      body: body(pathname),
    });

    expect(result).toMatchObject({
      ok: false,
      status: 400,
      code: "file_too_large",
    });
  });

  it("accepts a file of exactly 10 MB", async () => {
    const store = new FakeImageStore();
    const pathname = await uploaded(store, {
      bytes: new Uint8Array(MAX_UPLOAD_BYTES),
    });

    const result = await finalizeUpload({
      db: testDb(),
      store,
      owner: visitor(),
      body: body(pathname),
    });

    expect(result.ok).toBe(true);
  });

  it("refuses to finalize the same upload twice, even for another owner", async () => {
    const store = new FakeImageStore();
    const pathname = await uploaded(store);
    const first = await finalizeUpload({
      db: testDb(),
      store,
      owner: visitor(),
      body: body(pathname),
    });

    const again = await finalizeUpload({
      db: testDb(),
      store,
      owner: visitor(),
      body: body(pathname),
    });

    expect(first.ok).toBe(true);
    expect(again).toMatchObject({
      ok: false,
      status: 409,
      code: "already_finalized",
    });
    const rows = await testDb()
      .select()
      .from(photos)
      .where(eq(photos.originalUrl, (await store.stat(pathname))?.url ?? ""));
    expect(rows).toHaveLength(1);
  });

  it("never echoes the stored URL or file name in an error", async () => {
    const store = new FakeImageStore();
    const pathname = await uploaded(store, { contentType: "text/html" });

    const result = await finalizeUpload({
      db: testDb(),
      store,
      owner: visitor(),
      body: body(pathname, { fileName: "secret-family-name.jpg" }),
    });

    const text = JSON.stringify(result);
    expect(text).not.toContain("fake-store.test");
    expect(text).not.toContain(pathname);
    expect(text).not.toContain("secret-family-name");
  });
});
