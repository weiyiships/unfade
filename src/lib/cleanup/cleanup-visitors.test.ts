import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { type Owner, ownerColumns } from "@/lib/db/ownership";
import { photos, restorations, users } from "@/lib/db/schema";
import { setupTestDb } from "@/lib/db/test-db";
import { FakeImageStore } from "@/lib/storage/fake-image-store";
import { cleanupVisitorData } from "./cleanup-visitors";

const testDb = setupTestDb();

const NOW = new Date("2026-12-07T09:00:00.000Z");
const HOUR = 60 * 60 * 1000;
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * HOUR);
const ORIGIN = "https://fake-store.test/";
const bytes = new Uint8Array([1, 2, 3]);

let store: FakeImageStore;

beforeEach(async () => {
  store = new FakeImageStore();
  // Each test starts from empty tables; the cascade clears restorations.
  await testDb().delete(photos);
  await testDb().delete(users);
});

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

/** A photo with its original in the store and one succeeded restoration. */
async function restoredPhoto(owner: Owner, createdAt: Date) {
  const originalUrl = `${ORIGIN}originals/${randomUUID()}.jpg`;
  const resultUrl = `${ORIGIN}results/${randomUUID()}.png`;
  store.seed(originalUrl, bytes, "image/jpeg", createdAt);
  store.seed(resultUrl, bytes, "image/png", createdAt);
  const [photo] = await testDb()
    .insert(photos)
    .values({
      originalUrl,
      fileName: "aunt.jpg",
      width: 10,
      height: 10,
      createdAt,
      ...ownerColumns(owner),
    })
    .returning();
  await testDb()
    .insert(restorations)
    .values({
      photoId: photo.id,
      optionsJson: { restore: true, faces: false, colorize: false },
      status: "succeeded",
      resultUrl,
    });
  return { photo, originalUrl, resultUrl };
}

async function photoExists(id: string) {
  const rows = await testDb().select().from(photos).where(eq(photos.id, id));
  return rows.length === 1;
}

const stored = async (url: string) => (await store.read(url)) !== null;

const run = (options?: { batchSize?: number; maxPhotos?: number }) =>
  cleanupVisitorData({ db: testDb(), store, now: NOW, ...options });

describe("cleanupVisitorData", () => {
  it("deletes visitor photos older than 24 hours with their restorations and both blobs", async () => {
    const old = await restoredPhoto(visitor(), hoursAgo(25));

    const report = await run();

    expect(await photoExists(old.photo.id)).toBe(false);
    const left = await testDb()
      .select()
      .from(restorations)
      .where(eq(restorations.photoId, old.photo.id));
    expect(left).toEqual([]);
    expect(await stored(old.originalUrl)).toBe(false);
    expect(await stored(old.resultUrl)).toBe(false);
    expect(report).toEqual({
      photosDeleted: 1,
      blobsDeleted: 2,
      leftoversDeleted: 0,
      more: false,
    });
  });

  it("keeps visitor photos younger than 24 hours", async () => {
    const fresh = await restoredPhoto(visitor(), hoursAgo(23));

    await run();

    expect(await photoExists(fresh.photo.id)).toBe(true);
    expect(await stored(fresh.originalUrl)).toBe(true);
    expect(await stored(fresh.resultUrl)).toBe(true);
  });

  it("never deletes an account user's photos, restorations, or blobs, however old", async () => {
    const account = await restoredPhoto(await accountUser(), hoursAgo(24 * 90));

    const report = await run();

    expect(await photoExists(account.photo.id)).toBe(true);
    expect(await stored(account.originalUrl)).toBe(true);
    expect(await stored(account.resultUrl)).toBe(true);
    expect(report.photosDeleted).toBe(0);
    expect(report.leftoversDeleted).toBe(0);
  });

  it("keeps an account photo's blobs even when its row stores the URL in another form than the listing", async () => {
    // The listing's URL and the stored one can differ in host or query
    // string; the pathname is what identifies a blob, so that's compared.
    const pathname = `originals/${randomUUID()}.jpg`;
    const resultPathname = `results/${randomUUID()}.png`;
    store.seed(`${ORIGIN}${pathname}`, bytes, "image/jpeg", hoursAgo(24 * 30));
    store.seed(
      `${ORIGIN}${resultPathname}`,
      bytes,
      "image/png",
      hoursAgo(24 * 30),
    );
    const owner = await accountUser();
    const [photo] = await testDb()
      .insert(photos)
      .values({
        originalUrl: `https://other-host.example/${pathname}?v=1`,
        fileName: "aunt.jpg",
        width: 10,
        height: 10,
        createdAt: hoursAgo(24 * 30),
        ...ownerColumns(owner),
      })
      .returning();
    await testDb()
      .insert(restorations)
      .values({
        photoId: photo.id,
        optionsJson: { restore: true, faces: false, colorize: false },
        status: "succeeded",
        resultUrl: `https://other-host.example/${resultPathname}#x`,
      });

    const report = await run();

    expect(await stored(`${ORIGIN}${pathname}`)).toBe(true);
    expect(await stored(`${ORIGIN}${resultPathname}`)).toBe(true);
    expect(report.leftoversDeleted).toBe(0);
  });

  it("deletes old uploads under originals/ that never became a photo, and keeps recent ones", async () => {
    const abandoned = `${ORIGIN}originals/${randomUUID()}.jpg`;
    const beingSaved = `${ORIGIN}originals/${randomUUID()}.jpg`;
    store.seed(abandoned, bytes, "image/jpeg", hoursAgo(25));
    store.seed(beingSaved, bytes, "image/jpeg", hoursAgo(1));

    const report = await run();

    expect(await stored(abandoned)).toBe(false);
    expect(await stored(beingSaved)).toBe(true);
    expect(report.leftoversDeleted).toBe(1);
  });

  it("deletes old result blobs that no restoration points to", async () => {
    const strayResult = `${ORIGIN}results/${randomUUID()}.png`;
    store.seed(strayResult, bytes, "image/png", hoursAgo(25));

    await run();

    expect(await stored(strayResult)).toBe(false);
  });

  it("keeps the rows when deleting blobs fails, so the next run finds them again", async () => {
    const old = await restoredPhoto(visitor(), hoursAgo(25));
    store.delete = async () => {
      throw new Error("Vercel Blob: service unavailable");
    };

    await expect(run()).rejects.toThrow(/unavailable/);

    expect(await photoExists(old.photo.id)).toBe(true);
  });

  it("deletes nothing on a second run, and doesn't fail", async () => {
    await restoredPhoto(visitor(), hoursAgo(25));
    await run();

    expect(await run()).toEqual({
      photosDeleted: 0,
      blobsDeleted: 0,
      leftoversDeleted: 0,
      more: false,
    });
  });

  it("works in batches and stops at the per-run limit, saying there is more", async () => {
    for (let i = 0; i < 5; i++)
      await restoredPhoto(visitor(), hoursAgo(30 + i));

    const first = await run({ batchSize: 2, maxPhotos: 3 });

    expect(first.photosDeleted).toBe(3);
    expect(first.more).toBe(true);
    // The leftover sweep must not take the blobs of photos still waiting.
    const waiting = await testDb().select().from(photos);
    expect(waiting).toHaveLength(2);
    for (const photo of waiting) {
      expect(await stored(photo.originalUrl)).toBe(true);
    }

    const second = await run({ batchSize: 2, maxPhotos: 3 });
    expect(second).toMatchObject({ photosDeleted: 2, more: false });
  });
});
