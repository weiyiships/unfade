import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  findOwnedPhoto,
  findOwnedRestoration,
  type Owner,
  ownerColumns,
} from "./ownership";
import { photos, restorations, users } from "./schema";
import { setupTestDb } from "./test-db";

const testDb = setupTestDb();

const visitor = (): Owner => ({ kind: "visitor", visitorId: randomUUID() });

async function userOwner(): Promise<Owner> {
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
      width: 100,
      height: 100,
      ...ownerColumns(owner),
    })
    .returning();
  return photo;
}

async function createRestoration(photoId: string) {
  const [restoration] = await testDb()
    .insert(restorations)
    .values({
      photoId,
      optionsJson: { restore: true, faces: false, colorize: false },
    })
    .returning();
  return restoration;
}

const MISSING_ID = "00000000-0000-4000-8000-000000000000";

describe("ownerColumns", () => {
  it("sets only user_id for an account user", () => {
    expect(ownerColumns({ kind: "user", userId: "u1" })).toEqual({
      userId: "u1",
      visitorSessionId: null,
    });
  });

  it("sets only visitor_session_id for a visitor", () => {
    expect(ownerColumns({ kind: "visitor", visitorId: "v1" })).toEqual({
      userId: null,
      visitorSessionId: "v1",
    });
  });
});

describe("findOwnedPhoto", () => {
  it("returns a visitor's photo to that visitor", async () => {
    const owner = visitor();
    const photo = await createPhoto(owner);

    expect(await findOwnedPhoto(testDb(), photo.id, owner)).toEqual(photo);
  });

  it("returns an account user's photo to that user", async () => {
    const owner = await userOwner();
    const photo = await createPhoto(owner);

    expect(await findOwnedPhoto(testDb(), photo.id, owner)).toEqual(photo);
  });

  it("hides a photo from another visitor, another user, and a missing id alike", async () => {
    const photo = await createPhoto(visitor());
    const userPhoto = await createPhoto(await userOwner());

    expect(await findOwnedPhoto(testDb(), photo.id, visitor())).toBeNull();
    expect(
      await findOwnedPhoto(testDb(), photo.id, await userOwner()),
    ).toBeNull();
    expect(
      await findOwnedPhoto(testDb(), userPhoto.id, await userOwner()),
    ).toBeNull();
    expect(await findOwnedPhoto(testDb(), MISSING_ID, visitor())).toBeNull();
  });

  it("doesn't let a visitor id match a user id or the other way round", async () => {
    const owner = await userOwner();
    if (owner.kind !== "user") throw new Error("expected a user owner");
    const photo = await createPhoto(owner);

    expect(
      await findOwnedPhoto(testDb(), photo.id, {
        kind: "visitor",
        visitorId: owner.userId,
      }),
    ).toBeNull();
  });
});

describe("findOwnedRestoration", () => {
  it("returns the restoration with its photo to the photo's owner", async () => {
    const owner = visitor();
    const photo = await createPhoto(owner);
    const restoration = await createRestoration(photo.id);

    expect(await findOwnedRestoration(testDb(), restoration.id, owner)).toEqual(
      {
        restoration,
        photo,
      },
    );
  });

  it("hides a restoration from anyone else and for a missing id", async () => {
    const photo = await createPhoto(visitor());
    const restoration = await createRestoration(photo.id);

    expect(
      await findOwnedRestoration(testDb(), restoration.id, visitor()),
    ).toBeNull();
    expect(
      await findOwnedRestoration(testDb(), restoration.id, await userOwner()),
    ).toBeNull();
    expect(
      await findOwnedRestoration(testDb(), MISSING_ID, visitor()),
    ).toBeNull();
  });
});
