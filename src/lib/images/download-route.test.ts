import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/restorations/[id]/download/route";
import { ownerColumns } from "@/lib/db/ownership";
import { photos, restorations } from "@/lib/db/schema";
import { setupTestDb } from "@/lib/db/test-db";
import {
  ensureVisitorSession,
  VISITOR_COOKIE,
} from "@/lib/session/request-owner";
import type { FakeImageStore } from "@/lib/storage/fake-image-store";
import { selectImageStore } from "@/lib/storage/select-image-store";

const testDb = setupTestDb();

vi.mock("@/lib/db/client", () => ({ getDb: () => testDb() }));

beforeEach(() => {
  vi.stubEnv("SESSION_SECRET", "download-route-secret-at-least-32-chars");
  vi.stubEnv("IMAGE_STORE", "fake");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const fakeStore = () =>
  selectImageStore({ IMAGE_STORE: "fake" }) as FakeImageStore;

async function seed(bytes?: Uint8Array) {
  const { owner, cookie } = await ensureVisitorSession(
    new NextRequest("http://localhost/"),
  );
  const resultUrl = `https://store.blob.example/results/${randomUUID()}.png`;
  fakeStore().seed(
    resultUrl,
    bytes ??
      new Uint8Array(
        await sharp({
          create: {
            width: 8,
            height: 6,
            channels: 3,
            background: { r: 1, g: 2, b: 3 },
          },
        })
          .png()
          .toBuffer(),
      ),
    "image/png",
  );
  const [photo] = await testDb()
    .insert(photos)
    .values({
      originalUrl: `https://store.blob.example/originals/${randomUUID()}.jpg`,
      fileName: "secret-family-name.jpg",
      width: 8,
      height: 6,
      ...ownerColumns(owner),
    })
    .returning();
  const [restoration] = await testDb()
    .insert(restorations)
    .values({
      photoId: photo.id,
      optionsJson: { restore: true, faces: false, colorize: false },
      status: "succeeded",
      resultUrl,
    })
    .returning();
  return { cookie: cookie.value, id: restoration.id };
}

function get(id: string, query: string, cookie?: string) {
  return GET(
    new NextRequest(
      `http://localhost/api/restorations/${id}/download${query}`,
      {
        headers: cookie ? { cookie: `${VISITOR_COOKIE}=${cookie}` } : {},
      },
    ),
    { params: Promise.resolve({ id }) },
  );
}

describe("GET /api/restorations/[id]/download", () => {
  it("reads the format from the query string", async () => {
    const { cookie, id } = await seed();

    const png = await get(id, "?format=png", cookie);
    const jpeg = await get(id, "?format=jpeg", cookie);

    expect(png.status).toBe(200);
    expect(png.headers.get("content-type")).toBe("image/png");
    expect(jpeg.status).toBe(200);
    expect(jpeg.headers.get("content-type")).toBe("image/jpeg");
  });

  // PRD FR-5: the download keeps the full restored resolution (#70).
  it.each(["png", "jpeg"] as const)(
    "sends a %s with the stored result's full pixel size",
    async (format) => {
      const stored = await sharp({
        create: {
          width: 1601,
          height: 1203,
          channels: 3,
          background: { r: 90, g: 60, b: 30 },
        },
      })
        .png()
        .toBuffer();
      const { cookie, id } = await seed(new Uint8Array(stored));

      const response = await get(id, `?format=${format}`, cookie);
      const bytes = Buffer.from(await response.arrayBuffer());

      expect(response.status).toBe(200);
      expect(await sharp(bytes).metadata()).toMatchObject({
        format,
        width: 1601,
        height: 1203,
      });
    },
  );

  it("answers a missing format with 400", async () => {
    const { cookie, id } = await seed();

    expect((await get(id, "", cookie)).status).toBe(400);
  });

  it("answers an undecodable result with a generic 500 and logs it once, naming nothing", async () => {
    const { cookie, id } = await seed(new TextEncoder().encode("garbage"));
    const stderr = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await get(id, "?format=jpeg", cookie);
    const text = await response.text();

    expect(response.status).toBe(500);
    expect(JSON.parse(text)).toEqual({
      error: { code: "internal_error", message: "Something went wrong" },
    });
    expect(response.headers.get("content-disposition")).toBeNull();
    expect(stderr).toHaveBeenCalledTimes(1);
    const line = String(stderr.mock.calls[0][0]);
    expect(JSON.parse(line)).toMatchObject({
      level: "error",
      event: "downloads.restoration",
    });
    for (const leak of ["blob.example", "secret-family-name"]) {
      expect(text).not.toContain(leak);
      expect(line).not.toContain(leak);
    }
    stderr.mockRestore();
  });
});
