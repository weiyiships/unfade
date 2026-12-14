import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/cron/cleanup-visitors/route";
import { photos } from "@/lib/db/schema";
import { setupTestDb } from "@/lib/db/test-db";
import type { FakeImageStore } from "@/lib/storage/fake-image-store";
import { selectImageStore } from "@/lib/storage/select-image-store";

const testDb = setupTestDb();

vi.mock("@/lib/db/client", () => ({ getDb: () => testDb() }));

const SECRET = "cronRouteSecret0123456789"; // gitleaks:allow -- test value, not a credential
const URL_PATH = "http://localhost/api/cron/cleanup-visitors";

beforeEach(() => {
  vi.stubEnv("IMAGE_STORE", "fake");
  vi.stubEnv("CRON_SECRET", SECRET);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const fakeStore = () =>
  selectImageStore({ IMAGE_STORE: "fake" }) as FakeImageStore;

/** A visitor photo two days old, which the job should delete. */
async function expiredVisitorPhoto() {
  const originalUrl = `https://fake-store.test/originals/${randomUUID()}.jpg`;
  const twoDaysAgo = new Date(Date.now() - 48 * 60 * 60 * 1000);
  fakeStore().seed(originalUrl, new Uint8Array([1]), "image/jpeg", twoDaysAgo);
  const [photo] = await testDb()
    .insert(photos)
    .values({
      originalUrl,
      fileName: "cousin.jpg",
      width: 10,
      height: 10,
      createdAt: twoDaysAgo,
      visitorSessionId: randomUUID(),
    })
    .returning();
  return photo;
}

async function exists(photoId: string) {
  const rows = await testDb()
    .select()
    .from(photos)
    .where(eq(photos.id, photoId));
  return rows.length === 1;
}

const call = (authorization?: string) =>
  GET(
    new NextRequest(URL_PATH, {
      headers: authorization ? { authorization } : {},
    }),
  );

describe("GET /api/cron/cleanup-visitors", () => {
  it("runs the cleanup for Vercel Cron's bearer secret and reports counts", async () => {
    const photo = await expiredVisitorPhoto();

    const response = await call(`Bearer ${SECRET}`);

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toMatchObject({
      photosDeleted: 1,
      blobsDeleted: 1,
      more: false,
    });
    expect(await exists(photo.id)).toBe(false);
  });

  it.each([
    ["no header", undefined],
    ["a wrong secret", "Bearer notTheRightSecret12345"],
    ["the secret without Bearer", SECRET],
  ])("returns 401 for %s and deletes nothing", async (_, header) => {
    const photo = await expiredVisitorPhoto();

    const response = await call(header);

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: { code: "unauthorized", message: expect.any(String) },
    });
    expect(await exists(photo.id)).toBe(true);
  });

  it("returns 500 and deletes nothing when CRON_SECRET isn't set", async () => {
    vi.stubEnv("CRON_SECRET", "");
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const photo = await expiredVisitorPhoto();

    const response = await call(`Bearer ${SECRET}`);

    expect(response.status).toBe(500);
    expect((await response.json()).error.code).toBe("not_configured");
    expect(await exists(photo.id)).toBe(true);
    expect(errors).toHaveBeenCalled();
  });

  it("returns a generic 500 and logs only the error name when the job fails", async () => {
    const photo = await expiredVisitorPhoto();
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(fakeStore(), "delete").mockRejectedValue(
      new Error(`could not delete ${photo.originalUrl}`),
    );

    const response = await call(`Bearer ${SECRET}`);

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: { code: "internal_error", message: "Something went wrong" },
    });
    const logged = errors.mock.calls.map((args) => args.join(" ")).join("\n");
    expect(logged).toContain("cron.cleanup");
    expect(logged).not.toContain("fake-store.test");
    expect(await exists(photo.id)).toBe(true);
  });
});
