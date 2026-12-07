import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { PG, pgErrorCode } from "./pg-error";
import { photos, users } from "./schema";
import { setupTestDb } from "./test-db";

const testDb = setupTestDb();

const newPhoto = (overrides: Partial<typeof photos.$inferInsert> = {}) => ({
  originalUrl: `https://blob.example/originals/${randomUUID()}.jpg`,
  fileName: "grandma.jpg",
  width: 1200,
  height: 800,
  visitorSessionId: randomUUID(),
  ...overrides,
});

async function createUser(email: string) {
  const [user] = await testDb()
    .insert(users)
    .values({ name: "Ada", email, passwordHash: "hash" })
    .returning();
  return user;
}

describe("photos table", () => {
  it("stores a visitor photo owned by a visitor session, not a user", async () => {
    const values = newPhoto();
    const [photo] = await testDb().insert(photos).values(values).returning();

    expect(photo.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(photo.userId).toBeNull();
    expect(photo.visitorSessionId).toMatch(/^[0-9a-f-]{36}$/);
    expect(photo.createdAt).toBeInstanceOf(Date);
    expect(photo).toMatchObject(values);
  });

  it("links a photo to its owner", async () => {
    const user = await createUser("owner@example.com");
    const [photo] = await testDb()
      .insert(photos)
      .values(newPhoto({ userId: user.id, visitorSessionId: null }))
      .returning();

    expect(photo.userId).toBe(user.id);
  });

  it("rejects a photo for a user that does not exist", async () => {
    expect(
      await pgErrorCode(
        testDb()
          .insert(photos)
          .values(
            newPhoto({
              userId: "00000000-0000-4000-8000-000000000000",
              visitorSessionId: null,
            }),
          ),
      ),
    ).toBe(PG.foreignKeyViolation);
  });

  it.each([
    { width: 0, height: 800 },
    { width: 1200, height: 0 },
    { width: -1, height: 800 },
  ])("rejects non-positive dimensions %o", async (dimensions) => {
    expect(
      await pgErrorCode(testDb().insert(photos).values(newPhoto(dimensions))),
    ).toBe(PG.checkViolation);
  });

  it("deletes a user's photos when the user is deleted", async () => {
    const user = await createUser("leaving@example.com");
    await testDb()
      .insert(photos)
      .values(newPhoto({ userId: user.id, visitorSessionId: null }));

    await testDb().delete(users).where(eq(users.id, user.id));

    expect(
      await testDb().select().from(photos).where(eq(photos.userId, user.id)),
    ).toEqual([]);
  });

  it("rejects a second photo for the same stored image (#8)", async () => {
    const originalUrl = `https://blob.example/originals/${randomUUID()}.png`;
    await testDb().insert(photos).values(newPhoto({ originalUrl }));

    expect(
      await pgErrorCode(
        testDb().insert(photos).values(newPhoto({ originalUrl })),
      ),
    ).toBe(PG.uniqueViolation);
  });

  describe("exactly one owner (#9)", () => {
    it("rejects a photo with neither a user nor a visitor session", async () => {
      expect(
        await pgErrorCode(
          testDb()
            .insert(photos)
            .values(newPhoto({ visitorSessionId: null })),
        ),
      ).toBe(PG.checkViolation);
    });

    it("rejects a photo owned by both a user and a visitor session", async () => {
      const user = await createUser("both@example.com");

      expect(
        await pgErrorCode(
          testDb()
            .insert(photos)
            .values(newPhoto({ userId: user.id })),
        ),
      ).toBe(PG.checkViolation);
    });
  });
});
