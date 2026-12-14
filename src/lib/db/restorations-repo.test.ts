import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { ZodError } from "zod";
import { describe, expect, it } from "vitest";
import { photos, restorations } from "./schema";
import {
  InvalidStoredOptionsError,
  insertQueuedRestoration,
  parseStoredOptions,
} from "./restorations";
import { setupTestDb } from "./test-db";

const testDb = setupTestDb();

async function createPhoto() {
  const [photo] = await testDb()
    .insert(photos)
    .values({
      visitorSessionId: randomUUID(),
      originalUrl: `https://blob.example/originals/${randomUUID()}.png`,
      fileName: "portrait.png",
      width: 800,
      height: 600,
    })
    .returning();
  return photo;
}

async function storedOptionsJson(id: string) {
  const [row] = await testDb()
    .select({ optionsJson: restorations.optionsJson })
    .from(restorations)
    .where(eq(restorations.id, id));
  return row.optionsJson;
}

describe("insertQueuedRestoration", () => {
  it("saves a queued restoration with the chosen options", async () => {
    const photo = await createPhoto();
    const restoration = await insertQueuedRestoration(testDb(), {
      photoId: photo.id,
      options: { faces: true, upscale: 4 },
    });

    expect(restoration).toMatchObject({ photoId: photo.id, status: "queued" });
    expect(await storedOptionsJson(restoration.id)).toEqual({
      restore: true,
      faces: true,
      colorize: false,
      upscale: 4,
    });
  });

  it("stores defaults explicitly so a row never relies on schema defaults", async () => {
    const photo = await createPhoto();
    const restoration = await insertQueuedRestoration(testDb(), {
      photoId: photo.id,
      options: {},
    });

    expect(await storedOptionsJson(restoration.id)).toEqual({
      restore: true,
      faces: false,
      colorize: false,
    });
  });

  it("refuses an empty selection without writing a row", async () => {
    const photo = await createPhoto();

    await expect(
      insertQueuedRestoration(testDb(), {
        photoId: photo.id,
        options: { restore: false },
      }),
    ).rejects.toBeInstanceOf(ZodError);
    expect(
      await testDb()
        .select()
        .from(restorations)
        .where(eq(restorations.photoId, photo.id)),
    ).toEqual([]);
  });

  it("round-trips through Postgres and parses back to the same options", async () => {
    const photo = await createPhoto();
    const restoration = await insertQueuedRestoration(testDb(), {
      photoId: photo.id,
      options: { restore: false, colorize: true, upscale: 2 },
    });

    expect(parseStoredOptions(await storedOptionsJson(restoration.id))).toEqual(
      { restore: false, faces: false, colorize: true, upscale: 2 },
    );
  });
});

describe("parseStoredOptions", () => {
  it("rejects a stored row with invalid options", async () => {
    const photo = await createPhoto();
    const [row] = await testDb()
      .execute<{ id: string }>(
        sql`insert into restorations (photo_id, options_json) values (${photo.id}, '{"upscale": 8, "sharpen": true}') returning id`,
      )
      .then((r) => r.rows);

    expect(() => parseStoredOptions(undefined)).toThrow(
      InvalidStoredOptionsError,
    );
    const tampered = await storedOptionsJson(row.id);
    expect(() => parseStoredOptions(tampered)).toThrow(
      InvalidStoredOptionsError,
    );
    expect(() =>
      parseStoredOptions({ restore: false, faces: false, colorize: false }),
    ).toThrow(InvalidStoredOptionsError);
  });

  it("does not echo stored values in its error message", () => {
    try {
      parseStoredOptions({ upscale: "secret-ish" });
      expect.unreachable();
    } catch (error) {
      expect(String(error)).not.toContain("secret-ish");
    }
  });
});
