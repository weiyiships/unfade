import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { type Owner, ownerColumns } from "./ownership";
import { photos, restorations, users } from "./schema";
import { setupTestDb } from "./test-db";
import {
  deleteVisitorPhotos,
  findExpiredVisitorPhotos,
  findStoredPathnames,
} from "./visitor-cleanup";

const testDb = setupTestDb();

const CUTOFF = new Date("2026-12-06T09:00:00.000Z");
const before = (ms: number) => new Date(CUTOFF.getTime() - ms);
const HOUR = 60 * 60 * 1000;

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

async function createPhoto(owner: Owner, createdAt: Date) {
  const [photo] = await testDb()
    .insert(photos)
    .values({
      originalUrl: `https://blob.example/originals/${randomUUID()}.jpg`,
      fileName: "aunt.jpg",
      width: 10,
      height: 10,
      createdAt,
      ...ownerColumns(owner),
    })
    .returning();
  return photo;
}

async function createRestoration(photoId: string, resultUrl: string | null) {
  const [row] = await testDb()
    .insert(restorations)
    .values({
      photoId,
      optionsJson: { restore: true, faces: false, colorize: false },
      status: resultUrl ? "succeeded" : "failed",
      resultUrl,
    })
    .returning();
  return row;
}

const resultUrl = () => `https://blob.example/results/${randomUUID()}.png`;

async function photoExists(id: string) {
  const rows = await testDb().select().from(photos).where(eq(photos.id, id));
  return rows.length === 1;
}

describe("findExpiredVisitorPhotos", () => {
  it("returns visitor photos created before the cutoff, with every result URL", async () => {
    const photo = await createPhoto(visitor(), before(HOUR));
    const r1 = resultUrl();
    const r2 = resultUrl();
    await createRestoration(photo.id, r1);
    await createRestoration(photo.id, r2);
    await createRestoration(photo.id, null);

    const expired = await findExpiredVisitorPhotos(testDb(), CUTOFF, 1000);
    const found = expired.find((e) => e.photoId === photo.id);

    expect(found?.originalUrl).toBe(photo.originalUrl);
    expect(found?.resultUrls.sort()).toEqual([r1, r2].sort());
  });

  it("keeps a photo created exactly at the cutoff, and takes one a millisecond older", async () => {
    const atCutoff = await createPhoto(visitor(), CUTOFF);
    const older = await createPhoto(visitor(), before(1));

    const ids = (await findExpiredVisitorPhotos(testDb(), CUTOFF, 1000)).map(
      (e) => e.photoId,
    );

    expect(ids).toContain(older.id);
    expect(ids).not.toContain(atCutoff.id);
  });

  it("never returns account photos, however old", async () => {
    const accountPhoto = await createPhoto(
      await accountUser(),
      before(30 * 24 * HOUR),
    );

    const ids = (await findExpiredVisitorPhotos(testDb(), CUTOFF, 1000)).map(
      (e) => e.photoId,
    );

    expect(ids).not.toContain(accountPhoto.id);
  });

  it("returns at most `limit` photos, oldest first", async () => {
    // Older than anything else in this file, so these three come first.
    const base = 365 * 24 * HOUR;
    const oldest = await createPhoto(visitor(), before(base + 3));
    const middle = await createPhoto(visitor(), before(base + 2));
    await createPhoto(visitor(), before(base + 1));

    const ids = (await findExpiredVisitorPhotos(testDb(), CUTOFF, 2)).map(
      (e) => e.photoId,
    );

    expect(ids).toEqual([oldest.id, middle.id]);
  });
});

describe("deleteVisitorPhotos", () => {
  it("deletes visitor photos and, by cascade, their restorations", async () => {
    const photo = await createPhoto(visitor(), before(HOUR));
    const restoration = await createRestoration(photo.id, resultUrl());

    expect(await deleteVisitorPhotos(testDb(), [photo.id])).toBe(1);

    expect(await photoExists(photo.id)).toBe(false);
    const left = await testDb()
      .select()
      .from(restorations)
      .where(eq(restorations.id, restoration.id));
    expect(left).toEqual([]);
  });

  it("refuses to delete an account photo even when its id is passed in", async () => {
    const accountPhoto = await createPhoto(await accountUser(), before(HOUR));
    const visitorPhoto = await createPhoto(visitor(), before(HOUR));

    const deleted = await deleteVisitorPhotos(testDb(), [
      accountPhoto.id,
      visitorPhoto.id,
    ]);

    expect(deleted).toBe(1);
    expect(await photoExists(accountPhoto.id)).toBe(true);
    expect(await photoExists(visitorPhoto.id)).toBe(false);
  });

  it("deletes nothing for an empty list", async () => {
    expect(await deleteVisitorPhotos(testDb(), [])).toBe(0);
  });
});

describe("findStoredPathnames", () => {
  const pathOf = (url: string) => new URL(url).pathname.slice(1);

  it("returns the pathnames a photo or restoration still points to", async () => {
    const photo = await createPhoto(await accountUser(), before(HOUR));
    const saved = resultUrl();
    await createRestoration(photo.id, saved);
    const orphan = `originals/${randomUUID()}.jpg`;

    const found = await findStoredPathnames(testDb(), [
      pathOf(photo.originalUrl),
      pathOf(saved),
      orphan,
    ]);

    expect(found).toEqual(new Set([pathOf(photo.originalUrl), pathOf(saved)]));
  });

  it("matches a stored URL with another host, a query, or a fragment", async () => {
    const pathname = `originals/${randomUUID()}.jpg`;
    const resultPath = `results/${randomUUID()}.png`;
    const [photo] = await testDb()
      .insert(photos)
      .values({
        originalUrl: `https://cdn.other.example/${pathname}?download=1`,
        fileName: "aunt.jpg",
        width: 10,
        height: 10,
        ...ownerColumns(await accountUser()),
      })
      .returning();
    await createRestoration(photo.id, `https://x.example/${resultPath}#frag`);

    const found = await findStoredPathnames(testDb(), [pathname, resultPath]);

    expect(found).toEqual(new Set([pathname, resultPath]));
  });

  it("doesn't match a pathname that is only a suffix or prefix of a stored one", async () => {
    const photo = await createPhoto(await accountUser(), before(HOUR));
    const full = pathOf(photo.originalUrl);

    const found = await findStoredPathnames(testDb(), [
      full.slice(1),
      full.slice(0, -1),
    ]);

    expect(found).toEqual(new Set());
  });

  it("returns an empty set for no pathnames", async () => {
    expect(await findStoredPathnames(testDb(), [])).toEqual(new Set());
  });
});
