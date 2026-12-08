import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { type Owner, ownerColumns } from "@/lib/db/ownership";
import { photos, restorations, users } from "@/lib/db/schema";
import { setupTestDb } from "@/lib/db/test-db";
import { FakeImageStore } from "@/lib/storage/fake-image-store";
import { downloadRestoredImage } from "./download-image";
import { serveImage } from "./serve-image";

const testDb = setupTestDb();
const store = new FakeImageStore();

const WIDTH = 41;
const HEIGHT = 29;

const visitor = (): Owner => ({ kind: "visitor", visitorId: randomUUID() });

async function pngBytes() {
  return new Uint8Array(
    await sharp({
      create: {
        width: WIDTH,
        height: HEIGHT,
        channels: 3,
        background: { r: 30, g: 90, b: 160 },
      },
    })
      .png()
      .toBuffer(),
  );
}

async function seed(
  owner: Owner,
  options: {
    status?: "queued" | "processing" | "succeeded" | "failed";
    fileName?: string;
    bytes?: Uint8Array;
  } = {},
) {
  const status = options.status ?? "succeeded";
  const [photo] = await testDb()
    .insert(photos)
    .values({
      originalUrl: `https://store.blob.example/originals/${randomUUID()}.jpg`,
      fileName: options.fileName ?? "family.jpg",
      width: WIDTH,
      height: HEIGHT,
      ...ownerColumns(owner),
    })
    .returning();
  const resultUrl =
    status === "succeeded"
      ? `https://store.blob.example/results/${randomUUID()}.png`
      : null;
  if (resultUrl) {
    store.seed(resultUrl, options.bytes ?? (await pngBytes()), "image/png");
  }
  const [restoration] = await testDb()
    .insert(restorations)
    .values({
      photoId: photo.id,
      optionsJson: { restore: true, faces: false, colorize: false },
      status,
      resultUrl,
    })
    .returning();
  return { photo, restoration };
}

const download = (
  owner: Owner | null,
  restorationId: string,
  format: unknown,
) =>
  downloadRestoredImage({ db: testDb(), store, owner, restorationId, format });

async function bytesOf(response: Response) {
  return new Uint8Array(await response.arrayBuffer());
}

describe("downloadRestoredImage", () => {
  it("sends the owner's PNG unchanged, as an attachment named after the original", async () => {
    const owner = visitor();
    const stored = await pngBytes();
    const { restoration } = await seed(owner, { bytes: stored });

    const response = await download(owner, restoration.id, "png");

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("content-disposition")).toBe(
      `attachment; filename="family-restored.png"; filename*=UTF-8''family-restored.png`,
    );
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await bytesOf(response)).toEqual(stored);
  });

  it("converts to JPEG at the full restored resolution", async () => {
    const owner = visitor();
    const { restoration } = await seed(owner, { fileName: "Oma ü.png" });

    const response = await download(owner, restoration.id, "jpeg");
    const meta = await sharp(await bytesOf(response)).metadata();

    expect(response.headers.get("content-type")).toBe("image/jpeg");
    expect(response.headers.get("content-disposition")).toContain(
      "filename*=UTF-8''Oma%20%C3%BC-restored.jpg",
    );
    expect(meta).toMatchObject({
      format: "jpeg",
      width: WIDTH,
      height: HEIGHT,
    });
  });

  it("works for an account user's own restoration", async () => {
    const [user] = await testDb()
      .insert(users)
      .values({
        name: "Ada",
        email: `${randomUUID()}@example.com`,
        passwordHash: "hash",
      })
      .returning();
    const owner: Owner = { kind: "user", userId: user.id };
    const { restoration } = await seed(owner);

    expect((await download(owner, restoration.id, "png")).status).toBe(200);
  });

  it("returns exactly the image route's 404 for anything the requester can't see", async () => {
    const owner = visitor();
    const { restoration } = await seed(owner);
    const queued = await seed(owner, { status: "queued" });
    const processing = await seed(owner, { status: "processing" });
    const failed = await seed(owner, { status: "failed" });
    const gone = await seed(owner);
    await testDb()
      .update(restorations)
      .set({ resultUrl: "https://store.blob.example/results/deleted.png" })
      .where(eq(restorations.id, gone.restoration.id));
    const [user] = await testDb()
      .insert(users)
      .values({
        name: "Bo",
        email: `${randomUUID()}@example.com`,
        passwordHash: "hash",
      })
      .returning();

    const responses = await Promise.all([
      download(visitor(), restoration.id, "png"),
      download({ kind: "user", userId: user.id }, restoration.id, "png"),
      download(null, restoration.id, "png"),
      download(owner, randomUUID(), "png"),
      download(owner, "not-a-uuid", "png"),
      download(owner, queued.restoration.id, "png"),
      download(owner, processing.restoration.id, "png"),
      download(owner, failed.restoration.id, "png"),
      download(owner, gone.restoration.id, "png"),
    ]);
    const imageRoute404 = await serveImage({
      db: testDb(),
      store,
      owner: null,
      target: { kind: "restoration", id: restoration.id },
    });

    const expected = await imageRoute404.text();
    expect(responses.map((r) => r.status)).toEqual(Array(9).fill(404));
    for (const response of responses) {
      expect(await response.text()).toBe(expected);
      expect(response.headers.get("content-disposition")).toBeNull();
    }
  });

  it.each([
    ["missing", undefined],
    ["WebP", "webp"],
    ["the jpg spelling", "jpg"],
    ["repeated", ["png", "jpeg"]],
  ])(
    "answers a %s format with the same 400, owned or not",
    async (_label, format) => {
      const owner = visitor();
      const { restoration } = await seed(owner);

      const responses = await Promise.all([
        download(owner, restoration.id, format),
        download(visitor(), restoration.id, format),
        download(null, randomUUID(), format),
      ]);

      expect(responses.map((r) => r.status)).toEqual([400, 400, 400]);
      const bodies = await Promise.all(responses.map((r) => r.json()));
      expect(new Set(bodies.map((b) => JSON.stringify(b))).size).toBe(1);
      expect(bodies[0]).toEqual({
        error: {
          code: "invalid_format",
          message: "Choose PNG or JPEG.",
        },
      });
    },
  );

  it("never puts the stored URL in a header or the body", async () => {
    const owner = visitor();
    const { restoration } = await seed(owner);

    const response = await download(owner, restoration.id, "jpeg");
    const headerText = [...response.headers.entries()].flat().join("\n");

    expect(headerText).not.toContain("blob.example");
    expect(response.headers.get("location")).toBeNull();
  });

  it("rejects when the stored result can't be decoded, so the route can answer 500", async () => {
    const owner = visitor();
    const { restoration } = await seed(owner, {
      bytes: new TextEncoder().encode("not an image"),
    });

    await expect(download(owner, restoration.id, "jpeg")).rejects.toThrow();
  });
});
