import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { type Owner, ownerColumns } from "@/lib/db/ownership";
import { photos, restorations } from "@/lib/db/schema";
import { setupTestDb } from "@/lib/db/test-db";
import { FakeImageStore } from "@/lib/storage/fake-image-store";
import { serveImage } from "./serve-image";

const testDb = setupTestDb();
const store = new FakeImageStore();
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 4, 5, 6]);

const visitor = (): Owner => ({ kind: "visitor", visitorId: randomUUID() });

async function createPhoto(owner: Owner) {
  const originalUrl = `https://store.blob.example/originals/${randomUUID()}.jpg`;
  store.seed(originalUrl, jpeg, "image/jpeg");
  const [photo] = await testDb()
    .insert(photos)
    .values({
      originalUrl,
      fileName: "grandpa.jpg",
      width: 10,
      height: 10,
      ...ownerColumns(owner),
    })
    .returning();
  return photo;
}

async function createRestoration(
  photoId: string,
  status: "queued" | "failed" | "succeeded",
) {
  const resultUrl =
    status === "succeeded"
      ? `https://store.blob.example/results/${randomUUID()}.png`
      : null;
  if (resultUrl) store.seed(resultUrl, png, "image/png");
  const [restoration] = await testDb()
    .insert(restorations)
    .values({
      photoId,
      optionsJson: { restore: true, faces: false, colorize: false },
      status,
      resultUrl,
    })
    .returning();
  return restoration;
}

const serve = (
  owner: Owner | null,
  target: { kind: "photo" | "restoration"; id: string },
) => serveImage({ db: testDb(), store, owner, target });

async function bodyBytes(response: Response) {
  return new Uint8Array(await response.arrayBuffer());
}

describe("serveImage", () => {
  it("streams the owner's original with private, no-sniff headers", async () => {
    const owner = visitor();
    const photo = await createPhoto(owner);

    const response = await serve(owner, { kind: "photo", id: photo.id });

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/jpeg");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await bodyBytes(response)).toEqual(jpeg);
  });

  it("streams the restored image of a succeeded restoration", async () => {
    const owner = visitor();
    const photo = await createPhoto(owner);
    const restoration = await createRestoration(photo.id, "succeeded");

    const response = await serve(owner, {
      kind: "restoration",
      id: restoration.id,
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(await bodyBytes(response)).toEqual(png);
  });

  it("returns the same 404 for another visitor's, missing, and malformed ids", async () => {
    const photo = await createPhoto(visitor());
    const restoration = await createRestoration(photo.id, "succeeded");

    const responses = await Promise.all([
      serve(visitor(), { kind: "photo", id: photo.id }),
      serve(visitor(), { kind: "restoration", id: restoration.id }),
      serve(null, { kind: "photo", id: photo.id }),
      serve(visitor(), { kind: "photo", id: randomUUID() }),
      serve(visitor(), { kind: "photo", id: "not-a-uuid" }),
      serve(visitor(), { kind: "restoration", id: "1 or 1=1" }),
    ]);

    const bodies = await Promise.all(responses.map((r) => r.json()));
    expect(responses.map((r) => r.status)).toEqual(Array(6).fill(404));
    expect(new Set(bodies.map((b) => JSON.stringify(b))).size).toBe(1);
    expect(bodies[0]).toEqual({
      error: { code: "not_found", message: "Image not found" },
    });
  });

  it.each(["queued", "failed"] as const)(
    "404s a %s restoration that has no result yet",
    async (status) => {
      const owner = visitor();
      const photo = await createPhoto(owner);
      const restoration = await createRestoration(photo.id, status);

      const response = await serve(owner, {
        kind: "restoration",
        id: restoration.id,
      });

      expect(response.status).toBe(404);
    },
  );

  it("404s when the stored image is gone", async () => {
    const owner = visitor();
    const photo = await createPhoto(owner);
    await testDb()
      .update(photos)
      .set({ originalUrl: "https://store.blob.example/originals/deleted.jpg" })
      .where(eq(photos.id, photo.id));

    expect((await serve(owner, { kind: "photo", id: photo.id })).status).toBe(
      404,
    );
  });

  it("never exposes the stored URL", async () => {
    const owner = visitor();
    const photo = await createPhoto(owner);

    const response = await serve(owner, { kind: "photo", id: photo.id });
    const headerText = [...response.headers.entries()].flat().join("\n");
    const bodyText = new TextDecoder().decode(await bodyBytes(response));

    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    expect(headerText).not.toContain("blob.example");
    expect(bodyText).not.toContain("blob.example");
  });

  it("sends a stored non-image type as an opaque download", async () => {
    const owner = visitor();
    const photo = await createPhoto(owner);
    store.seed(photo.originalUrl, jpeg, "text/html");

    const response = await serve(owner, { kind: "photo", id: photo.id });

    expect(response.headers.get("content-type")).toBe(
      "application/octet-stream",
    );
  });
});
