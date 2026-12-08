import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE } from "@/app/api/restorations/[id]/route";
import { ownerColumns, type Owner } from "@/lib/db/ownership";
import { photos, restorations, users } from "@/lib/db/schema";
import { setupTestDb } from "@/lib/db/test-db";
import {
  USER_COOKIE,
  userSessionCookie,
  VISITOR_COOKIE,
  ensureVisitorSession,
} from "@/lib/session/request-owner";
import type { FakeImageStore } from "@/lib/storage/fake-image-store";
import { selectImageStore } from "@/lib/storage/select-image-store";

const testDb = setupTestDb();

vi.mock("@/lib/db/client", () => ({ getDb: () => testDb() }));

beforeEach(() => {
  vi.stubEnv("SESSION_SECRET", "route-test-secret-at-least-32-chars!!");
  vi.stubEnv("IMAGE_STORE", "fake");
  vi.stubEnv("RESTORATION_PROVIDER", "fake");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const fakeStore = () =>
  selectImageStore({ IMAGE_STORE: "fake" }) as FakeImageStore;

async function signedInUser(): Promise<{ owner: Owner; cookie: string }> {
  const [user] = await testDb()
    .insert(users)
    .values({
      name: "Ada",
      email: `${randomUUID()}@example.com`,
      passwordHash: "hash",
    })
    .returning();
  const cookie = await userSessionCookie(user.id);
  return {
    owner: { kind: "user", userId: user.id },
    cookie: `${USER_COOKIE}=${cookie.value}`,
  };
}

async function signedInVisitor(): Promise<{ owner: Owner; cookie: string }> {
  const { owner, cookie } = await ensureVisitorSession(
    new NextRequest("http://localhost/"),
  );
  return { owner, cookie: `${VISITOR_COOKIE}=${cookie.value}` };
}

async function restorationOf(owner: Owner) {
  const originalUrl = `https://store.blob.example/originals/${randomUUID()}.jpg`;
  const resultUrl = `https://store.blob.example/results/${randomUUID()}.png`;
  fakeStore().seed(originalUrl, new Uint8Array([0xff, 0xd8]), "image/jpeg");
  fakeStore().seed(resultUrl, new Uint8Array([0x89, 0x50]), "image/png");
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
  return { photo, restoration, originalUrl, resultUrl };
}

function del(id: string, cookie?: string) {
  return DELETE(
    new NextRequest(`http://localhost/api/restorations/${id}`, {
      method: "DELETE",
      headers: cookie ? { cookie } : {},
    }),
    { params: Promise.resolve({ id }) },
  );
}

async function restorationExists(id: string) {
  const rows = await testDb()
    .select()
    .from(restorations)
    .where(eq(restorations.id, id));
  return rows.length === 1;
}

describe("DELETE /api/restorations/:id", () => {
  it("deletes the user's restoration, its photo, and both blobs with 204", async () => {
    const { owner, cookie } = await signedInUser();
    const { photo, restoration, originalUrl, resultUrl } =
      await restorationOf(owner);

    const response = await del(restoration.id, cookie);

    expect(response.status).toBe(204);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.text()).toBe("");
    expect(await restorationExists(restoration.id)).toBe(false);
    const photoRows = await testDb()
      .select()
      .from(photos)
      .where(eq(photos.id, photo.id));
    expect(photoRows).toEqual([]);
    expect(await fakeStore().read(originalUrl)).toBeNull();
    expect(await fakeStore().read(resultUrl)).toBeNull();
  });

  it("lets a visitor delete their own restoration", async () => {
    const { owner, cookie } = await signedInVisitor();
    const { restoration } = await restorationOf(owner);

    expect((await del(restoration.id, cookie)).status).toBe(204);
  });

  describe("returns the same 404 and deletes nothing", () => {
    async function expectUntouched(
      response: Response,
      found: Awaited<ReturnType<typeof restorationOf>>,
    ) {
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({
        error: { code: "not_found", message: "Restoration not found" },
      });
      expect(await restorationExists(found.restoration.id)).toBe(true);
      expect(await fakeStore().read(found.originalUrl)).not.toBeNull();
      expect(await fakeStore().read(found.resultUrl)).not.toBeNull();
    }

    it("for another user's restoration", async () => {
      const found = await restorationOf((await signedInUser()).owner);
      const { cookie } = await signedInUser();
      await expectUntouched(await del(found.restoration.id, cookie), found);
    });

    it("for a user's restoration asked for by a visitor", async () => {
      const found = await restorationOf((await signedInUser()).owner);
      const { cookie } = await signedInVisitor();
      await expectUntouched(await del(found.restoration.id, cookie), found);
    });

    it("for a visitor's restoration asked for by a user", async () => {
      const found = await restorationOf((await signedInVisitor()).owner);
      const { cookie } = await signedInUser();
      await expectUntouched(await del(found.restoration.id, cookie), found);
    });

    it("without a session", async () => {
      const found = await restorationOf((await signedInUser()).owner);
      await expectUntouched(await del(found.restoration.id), found);
    });
  });

  it("returns 404 for an id that isn't a uuid or doesn't exist", async () => {
    const { cookie } = await signedInUser();
    expect((await del("not-a-uuid", cookie)).status).toBe(404);
    expect((await del(randomUUID(), cookie)).status).toBe(404);
  });

  it("returns 404 the second time, so the client can treat it as deleted", async () => {
    const { owner, cookie } = await signedInUser();
    const { restoration } = await restorationOf(owner);

    await del(restoration.id, cookie);

    expect((await del(restoration.id, cookie)).status).toBe(404);
  });

  it("returns 500 and logs only the event and error name when deleting blobs fails", async () => {
    const { owner, cookie } = await signedInUser();
    const { restoration, resultUrl } = await restorationOf(owner);
    vi.spyOn(fakeStore(), "delete").mockRejectedValue(
      new Error(`could not delete ${resultUrl}`),
    );
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await del(restoration.id, cookie);

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: { code: "internal_error", message: "Something went wrong" },
    });
    expect(log).toHaveBeenCalledWith(
      JSON.stringify({
        level: "error",
        event: "restorations.delete",
        errorName: "Error",
      }),
    );
  });
});
