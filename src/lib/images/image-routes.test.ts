import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getPhotoImage } from "@/app/api/photos/[id]/image/route";
import { GET as getRestorationImage } from "@/app/api/restorations/[id]/image/route";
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

const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9]);

beforeEach(() => {
  vi.stubEnv("SESSION_SECRET", "route-test-secret-at-least-32-chars!!");
  vi.stubEnv("IMAGE_STORE", "fake");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const fakeStore = () =>
  selectImageStore({ IMAGE_STORE: "fake" }) as FakeImageStore;

async function newVisitor() {
  return ensureVisitorSession(new NextRequest("http://localhost/"));
}

async function seed() {
  const { owner, cookie } = await newVisitor();
  const originalUrl = `https://store.blob.example/originals/${randomUUID()}.jpg`;
  const resultUrl = `https://store.blob.example/results/${randomUUID()}.jpg`;
  fakeStore().seed(originalUrl, jpeg, "image/jpeg");
  fakeStore().seed(resultUrl, jpeg, "image/jpeg");
  const [photo] = await testDb()
    .insert(photos)
    .values({
      originalUrl,
      fileName: "family.jpg",
      width: 10,
      height: 10,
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
  return { cookie: cookie.value, photo, restoration };
}

function get(
  handler: typeof getPhotoImage,
  id: string,
  cookie?: string,
): Promise<Response> {
  const request = new NextRequest(`http://localhost/api/x/${id}/image`, {
    headers: cookie ? { cookie: `${VISITOR_COOKIE}=${cookie}` } : {},
  });
  return handler(request, { params: Promise.resolve({ id }) });
}

describe.each([
  ["GET /api/photos/[id]/image", getPhotoImage, "photo"],
  ["GET /api/restorations/[id]/image", getRestorationImage, "restoration"],
] as const)("%s", (_name, handler, kind) => {
  const idOf = (seeded: Awaited<ReturnType<typeof seed>>) =>
    kind === "photo" ? seeded.photo.id : seeded.restoration.id;

  it("serves the image to its owner", async () => {
    const seeded = await seed();

    const response = await get(handler, idOf(seeded), seeded.cookie);

    expect(response.status).toBe(200);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(jpeg);
  });

  it("returns 404 without a session", async () => {
    const seeded = await seed();

    expect((await get(handler, idOf(seeded))).status).toBe(404);
  });

  it("returns 404 to another visitor", async () => {
    const seeded = await seed();
    const other = await newVisitor();

    expect((await get(handler, idOf(seeded), other.cookie.value)).status).toBe(
      404,
    );
  });

  it("answers a server fault with a generic 500 and no stored URL", async () => {
    const seeded = await seed();
    vi.stubEnv("IMAGE_STORE", "");

    const response = await get(handler, idOf(seeded), seeded.cookie);
    const text = await response.text();

    expect(response.status).toBe(500);
    expect(JSON.parse(text)).toEqual({
      error: { code: "internal_error", message: "Something went wrong" },
    });
    expect(text).not.toContain("blob.example");
  });

  it("logs the fault once as images.<kind>, naming nothing private (#45)", async () => {
    const seeded = await seed();
    vi.stubEnv("IMAGE_STORE", "");
    const stderr = vi.spyOn(console, "error").mockImplementation(() => {});

    await get(handler, idOf(seeded), seeded.cookie);

    expect(stderr).toHaveBeenCalledTimes(1);
    const line = String(stderr.mock.calls[0][0]);
    expect(JSON.parse(line)).toMatchObject({
      level: "error",
      event: `images.${kind}`,
      errorName: "Error",
    });
    expect(line).not.toContain("blob.example");
    expect(line).not.toContain("family.jpg");
    stderr.mockRestore();
  });
});
