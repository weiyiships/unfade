import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { RestorationStatus } from "@/lib/domain/restoration-status";
import { listUserRestorations } from "./history";
import { type Owner, ownerColumns } from "./ownership";
import { photos, restorations, users } from "./schema";
import { setupTestDb } from "./test-db";

const testDb = setupTestDb();

async function createUser(): Promise<string> {
  const [user] = await testDb()
    .insert(users)
    .values({
      name: "Ada",
      email: `${randomUUID()}@example.com`,
      passwordHash: "hash",
    })
    .returning();
  return user.id;
}

async function createPhoto(owner: Owner) {
  const [photo] = await testDb()
    .insert(photos)
    .values({
      originalUrl: `https://blob.example/originals/${randomUUID()}.jpg`,
      fileName: "grandma.jpg",
      width: 640,
      height: 480,
      ...ownerColumns(owner),
    })
    .returning();
  return photo;
}

async function createRestoration(
  photoId: string,
  {
    status = "succeeded",
    createdAt = new Date(),
    optionsJson = { restore: true, faces: false, colorize: false },
  }: {
    status?: RestorationStatus;
    createdAt?: Date;
    optionsJson?: unknown;
  } = {},
) {
  const [row] = await testDb()
    .insert(restorations)
    .values({
      photoId,
      status,
      createdAt,
      // Written as stored JSON so a test can store invalid options.
      optionsJson: optionsJson as never,
      resultUrl:
        status === "succeeded"
          ? `https://blob.example/results/${randomUUID()}.png`
          : null,
    })
    .returning();
  return row;
}

const at = (iso: string) => new Date(iso);

describe("listUserRestorations", () => {
  it("lists a user's succeeded restorations newest first, with options and photo size", async () => {
    const userId = await createUser();
    const photo = await createPhoto({ kind: "user", userId });
    const older = await createRestoration(photo.id, {
      createdAt: at("2026-11-01T10:00:00Z"),
    });
    const newer = await createRestoration(photo.id, {
      createdAt: at("2026-11-02T10:00:00Z"),
      optionsJson: { restore: true, faces: true, colorize: false, upscale: 4 },
    });

    const entries = await listUserRestorations(testDb(), userId);

    expect(entries).toEqual([
      {
        id: newer.id,
        photoId: photo.id,
        options: { restore: true, faces: true, colorize: false, upscale: 4 },
        createdAt: at("2026-11-02T10:00:00Z"),
        width: 640,
        height: 480,
      },
      {
        id: older.id,
        photoId: photo.id,
        options: { restore: true, faces: false, colorize: false },
        createdAt: at("2026-11-01T10:00:00Z"),
        width: 640,
        height: 480,
      },
    ]);
  });

  it("orders across photos by restoration date, with a fixed order for ties", async () => {
    const userId = await createUser();
    const first = await createPhoto({ kind: "user", userId });
    const second = await createPhoto({ kind: "user", userId });
    const same = at("2026-11-05T08:00:00Z");
    const a = await createRestoration(first.id, { createdAt: same });
    const b = await createRestoration(second.id, { createdAt: same });
    const latest = await createRestoration(first.id, {
      createdAt: at("2026-11-06T08:00:00Z"),
    });

    const ids = (await listUserRestorations(testDb(), userId)).map((e) => e.id);

    const tied = [a.id, b.id].sort().reverse();
    expect(ids).toEqual([latest.id, ...tied]);
  });

  it("leaves out queued, processing, and failed restorations", async () => {
    const userId = await createUser();
    const photo = await createPhoto({ kind: "user", userId });
    const done = await createRestoration(photo.id);
    await createRestoration(photo.id, { status: "queued" });
    await createRestoration(photo.id, { status: "processing" });
    await createRestoration(photo.id, { status: "failed" });

    const ids = (await listUserRestorations(testDb(), userId)).map((e) => e.id);

    expect(ids).toEqual([done.id]);
  });

  it("never returns another user's restorations", async () => {
    const mine = await createUser();
    const theirs = await createUser();
    const myPhoto = await createPhoto({ kind: "user", userId: mine });
    const theirPhoto = await createPhoto({ kind: "user", userId: theirs });
    const myRestoration = await createRestoration(myPhoto.id);
    await createRestoration(theirPhoto.id);

    const ids = (await listUserRestorations(testDb(), mine)).map((e) => e.id);

    expect(ids).toEqual([myRestoration.id]);
  });

  it("never returns visitor restorations, even for a visitor id that equals the user id", async () => {
    const userId = await createUser();
    const visitorPhoto = await createPhoto({
      kind: "visitor",
      visitorId: userId,
    });
    await createRestoration(visitorPhoto.id);

    expect(await listUserRestorations(testDb(), userId)).toEqual([]);
  });

  it("is empty for a user with no restorations", async () => {
    expect(await listUserRestorations(testDb(), await createUser())).toEqual(
      [],
    );
  });

  it("keeps a row whose stored options are invalid, with options null", async () => {
    const userId = await createUser();
    const photo = await createPhoto({ kind: "user", userId });
    const bad = await createRestoration(photo.id, {
      optionsJson: { sharpen: true },
    });

    const [entry] = await listUserRestorations(testDb(), userId);

    expect(entry).toMatchObject({ id: bad.id, options: null });
  });

  it("returns no stored URLs or file names", async () => {
    const userId = await createUser();
    const photo = await createPhoto({ kind: "user", userId });
    await createRestoration(photo.id);

    const json = JSON.stringify(await listUserRestorations(testDb(), userId));

    expect(json).not.toContain("blob.example");
    expect(json).not.toContain("grandma.jpg");
  });
});
