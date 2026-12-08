import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import type { RestorationStatus } from "@/lib/domain/restoration-status";
import { deleteOwnedRestoration } from "./delete-restoration";
import { type Owner, ownerColumns } from "./ownership";
import { photos, restorations, users } from "./schema";
import { setupTestDb } from "./test-db";

const testDb = setupTestDb();

const visitor = (): Owner => ({ kind: "visitor", visitorId: randomUUID() });

async function accountUser(): Promise<Owner> {
  const [user] = await testDb()
    .insert(users)
    .values({
      name: "Ada",
      email: `${randomUUID()}@example.com`,
      passwordHash: "hash",
    })
    .returning();
  return { kind: "user", userId: user.id };
}

async function createPhoto(owner: Owner) {
  const [photo] = await testDb()
    .insert(photos)
    .values({
      originalUrl: `https://blob.example/originals/${randomUUID()}.jpg`,
      fileName: "aunt.jpg",
      width: 10,
      height: 10,
      ...ownerColumns(owner),
    })
    .returning();
  return photo;
}

async function createRestoration(
  photoId: string,
  status: RestorationStatus = "succeeded",
) {
  const [row] = await testDb()
    .insert(restorations)
    .values({
      photoId,
      optionsJson: { restore: true, faces: false, colorize: false },
      status,
      resultUrl:
        status === "succeeded"
          ? `https://blob.example/results/${randomUUID()}.png`
          : null,
    })
    .returning();
  return row;
}

async function photoExists(id: string) {
  const rows = await testDb().select().from(photos).where(eq(photos.id, id));
  return rows.length === 1;
}

async function restorationExists(id: string) {
  const rows = await testDb()
    .select()
    .from(restorations)
    .where(eq(restorations.id, id));
  return rows.length === 1;
}

describe("deleteOwnedRestoration", () => {
  it("deletes the only restoration and its photo, returning both stored URLs", async () => {
    const owner = await accountUser();
    const photo = await createPhoto(owner);
    const restoration = await createRestoration(photo.id);

    const deleted = await deleteOwnedRestoration(
      testDb(),
      restoration.id,
      owner,
    );

    expect(deleted).toEqual({
      storedUrls: [restoration.resultUrl, photo.originalUrl],
      photoDeleted: true,
    });
    expect(await restorationExists(restoration.id)).toBe(false);
    expect(await photoExists(photo.id)).toBe(false);
  });

  it("keeps the photo and its other entry when another restoration succeeded", async () => {
    const owner = await accountUser();
    const photo = await createPhoto(owner);
    const first = await createRestoration(photo.id);
    const second = await createRestoration(photo.id);

    const deleted = await deleteOwnedRestoration(testDb(), first.id, owner);

    expect(deleted).toEqual({
      storedUrls: [first.resultUrl],
      photoDeleted: false,
    });
    expect(await photoExists(photo.id)).toBe(true);
    expect(await restorationExists(second.id)).toBe(true);
  });

  it("removes the photo once its last succeeded restoration is deleted", async () => {
    const owner = await accountUser();
    const photo = await createPhoto(owner);
    const first = await createRestoration(photo.id);
    const second = await createRestoration(photo.id);

    await deleteOwnedRestoration(testDb(), first.id, owner);
    const deleted = await deleteOwnedRestoration(testDb(), second.id, owner);

    expect(deleted).toEqual({
      storedUrls: [second.resultUrl, photo.originalUrl],
      photoDeleted: true,
    });
    expect(await photoExists(photo.id)).toBe(false);
  });

  it("removes the photo when its two restorations are deleted at once", async () => {
    const owner = await accountUser();
    const photo = await createPhoto(owner);
    const first = await createRestoration(photo.id);
    const second = await createRestoration(photo.id);

    const results = await Promise.all([
      deleteOwnedRestoration(testDb(), first.id, owner),
      deleteOwnedRestoration(testDb(), second.id, owner),
    ]);

    expect(results.filter((r) => r?.photoDeleted)).toHaveLength(1);
    expect(await photoExists(photo.id)).toBe(false);
  });

  it("removes the photo when its other restorations all failed, cascading them", async () => {
    const owner = await accountUser();
    const photo = await createPhoto(owner);
    const kept = await createRestoration(photo.id);
    const failed = await createRestoration(photo.id, "failed");

    const deleted = await deleteOwnedRestoration(testDb(), kept.id, owner);

    expect(deleted?.photoDeleted).toBe(true);
    expect(await photoExists(photo.id)).toBe(false);
    expect(await restorationExists(failed.id)).toBe(false);
  });

  it.each(["queued", "processing"] as const)(
    "keeps the photo while another restoration is %s",
    async (status) => {
      const owner = await accountUser();
      const photo = await createPhoto(owner);
      const done = await createRestoration(photo.id);
      const running = await createRestoration(photo.id, status);

      const deleted = await deleteOwnedRestoration(testDb(), done.id, owner);

      expect(deleted).toEqual({
        storedUrls: [done.resultUrl],
        photoDeleted: false,
      });
      expect(await photoExists(photo.id)).toBe(true);
      expect(await restorationExists(running.id)).toBe(true);
    },
  );

  it("deletes a failed restoration that has no result blob", async () => {
    const owner = await accountUser();
    const photo = await createPhoto(owner);
    const failed = await createRestoration(photo.id, "failed");

    const deleted = await deleteOwnedRestoration(testDb(), failed.id, owner);

    expect(deleted).toEqual({
      storedUrls: [photo.originalUrl],
      photoDeleted: true,
    });
  });

  it("lets a visitor delete their own restoration", async () => {
    const owner = visitor();
    const photo = await createPhoto(owner);
    const restoration = await createRestoration(photo.id);

    const deleted = await deleteOwnedRestoration(
      testDb(),
      restoration.id,
      owner,
    );

    expect(deleted?.photoDeleted).toBe(true);
  });

  describe("someone else's restoration", () => {
    it.each([
      ["another user", accountUser],
      ["a visitor", async () => visitor()],
    ])("returns null for %s and deletes nothing", async (_, makeOther) => {
      const owner = await accountUser();
      const photo = await createPhoto(owner);
      const restoration = await createRestoration(photo.id);

      const deleted = await deleteOwnedRestoration(
        testDb(),
        restoration.id,
        await makeOther(),
      );

      expect(deleted).toBeNull();
      expect(await restorationExists(restoration.id)).toBe(true);
      expect(await photoExists(photo.id)).toBe(true);
    });

    it("returns null when a user asks for a visitor's restoration", async () => {
      const photo = await createPhoto(visitor());
      const restoration = await createRestoration(photo.id);

      const deleted = await deleteOwnedRestoration(
        testDb(),
        restoration.id,
        await accountUser(),
      );

      expect(deleted).toBeNull();
      expect(await restorationExists(restoration.id)).toBe(true);
    });
  });

  it("returns null for a restoration that doesn't exist", async () => {
    expect(
      await deleteOwnedRestoration(testDb(), randomUUID(), await accountUser()),
    ).toBeNull();
  });

  it("returns null the second time the same restoration is deleted", async () => {
    const owner = await accountUser();
    const photo = await createPhoto(owner);
    const restoration = await createRestoration(photo.id);

    await deleteOwnedRestoration(testDb(), restoration.id, owner);

    expect(
      await deleteOwnedRestoration(testDb(), restoration.id, owner),
    ).toBeNull();
  });
});
