import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { RESTORATION_STATUSES } from "@/lib/domain/restoration-status";
import { PG, pgErrorCode } from "./pg-error";
import { photos, restorationStatus, restorations } from "./schema";
import { setupTestDb } from "./test-db";

const testDb = setupTestDb();

async function createPhoto() {
  const [photo] = await testDb()
    .insert(photos)
    .values({
      originalUrl: `https://blob.example/originals/${randomUUID()}.png`,
      fileName: "wedding.png",
      width: 640,
      height: 480,
      visitorSessionId: "11111111-1111-4111-8111-111111111111",
    })
    .returning();
  return photo;
}

const options = {
  restore: true,
  faces: true,
  colorize: false,
  upscale: 2 as const,
};

describe("restorations table", () => {
  it("starts queued and stores the chosen options as JSON", async () => {
    const photo = await createPhoto();
    const [restoration] = await testDb()
      .insert(restorations)
      .values({ photoId: photo.id, optionsJson: options })
      .returning();

    expect(restoration).toMatchObject({
      photoId: photo.id,
      status: "queued",
      optionsJson: options,
      resultUrl: null,
      error: null,
      completedAt: null,
    });
    expect(restoration.createdAt).toBeInstanceOf(Date);
  });

  it("uses the domain's restoration statuses for its enum", () => {
    expect(restorationStatus.enumValues).toEqual([...RESTORATION_STATUSES]);
  });

  it("rejects a status outside the enum", async () => {
    const photo = await createPhoto();

    expect(
      await pgErrorCode(
        testDb().execute(
          sql`insert into restorations (photo_id, options_json, status) values (${photo.id}, '{}', 'cancelled')`,
        ),
      ),
    ).toBe(PG.invalidTextRepresentation);
  });

  it("rejects a restoration for a photo that does not exist", async () => {
    expect(
      await pgErrorCode(
        testDb().insert(restorations).values({
          photoId: "00000000-0000-4000-8000-000000000000",
          optionsJson: options,
        }),
      ),
    ).toBe(PG.foreignKeyViolation);
  });

  it("records a finished restoration's result", async () => {
    const photo = await createPhoto();
    const completedAt = new Date("2026-11-24T12:00:00Z");
    const [restoration] = await testDb()
      .insert(restorations)
      .values({
        photoId: photo.id,
        optionsJson: options,
        status: "succeeded",
        resultUrl: "https://blob.example/results/wedding.png",
        completedAt,
      })
      .returning();

    expect(restoration.resultUrl).toBe(
      "https://blob.example/results/wedding.png",
    );
    expect(restoration.completedAt).toEqual(completedAt);
  });

  it("deletes a photo's restorations when the photo is deleted", async () => {
    const photo = await createPhoto();
    await testDb()
      .insert(restorations)
      .values({ photoId: photo.id, optionsJson: options });

    await testDb().delete(photos).where(eq(photos.id, photo.id));

    expect(
      await testDb()
        .select()
        .from(restorations)
        .where(eq(restorations.photoId, photo.id)),
    ).toEqual([]);
  });

  describe("provider job tracking (#11)", () => {
    it("starts with no provider job, provider, or poll lease", async () => {
      const photo = await createPhoto();
      const [restoration] = await testDb()
        .insert(restorations)
        .values({ photoId: photo.id, optionsJson: options })
        .returning();

      expect(restoration).toMatchObject({
        providerJobId: null,
        provider: null,
        pollingUntil: null,
      });
    });

    it("saves and reads back the provider job id, provider, and lease", async () => {
      const photo = await createPhoto();
      const pollingUntil = new Date("2026-12-07T12:00:30.000Z");
      const [inserted] = await testDb()
        .insert(restorations)
        .values({
          photoId: photo.id,
          optionsJson: options,
          status: "processing",
          providerJobId: "abc123.faces.upscale-2",
          provider: "replicate",
          pollingUntil,
        })
        .returning();

      const [read] = await testDb()
        .select()
        .from(restorations)
        .where(eq(restorations.id, inserted.id));
      expect(read).toMatchObject({
        providerJobId: "abc123.faces.upscale-2",
        provider: "replicate",
        pollingUntil,
      });
    });

    it("rejects a provider outside the known adapters", async () => {
      const photo = await createPhoto();

      expect(
        await pgErrorCode(
          testDb().execute(
            sql`insert into restorations (photo_id, options_json, provider) values (${photo.id}, '{}', 'midjourney')`,
          ),
        ),
      ).toBe(PG.invalidTextRepresentation);
    });
  });
});
