import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { restorations } from "@/lib/db/schema";
import { setupTestDb } from "@/lib/db/test-db";
import type { DbClient } from "@/lib/db/types";
import type { ImageStore } from "@/lib/storage/image-store";
import { deleteRestoration } from "./delete-restoration";
import { createOwnedPhoto, PNG, visitor } from "./test-helpers";

const testDb = setupTestDb();

async function succeededRestoration(
  db: DbClient,
  photoId: string,
  store: { seed(url: string, bytes: Uint8Array, type: string): void },
) {
  const resultUrl = `https://fake-store.test/results/${randomUUID()}.png`;
  store.seed(resultUrl, PNG, "image/png");
  const [row] = await db
    .insert(restorations)
    .values({
      photoId,
      optionsJson: { restore: true, faces: false, colorize: false },
      status: "succeeded",
      resultUrl,
    })
    .returning();
  return row;
}

describe("deleteRestoration", () => {
  it("deletes the rows, then the original and result blobs", async () => {
    const owner = visitor();
    const { photo, store } = await createOwnedPhoto(testDb(), owner);
    const restoration = await succeededRestoration(testDb(), photo.id, store);

    const result = await deleteRestoration({
      db: testDb(),
      store,
      owner,
      restorationId: restoration.id,
    });

    expect(result).toEqual({ ok: true });
    expect(await store.read(photo.originalUrl)).toBeNull();
    expect(await store.read(restoration.resultUrl ?? "")).toBeNull();
  });

  it("keeps the original while another restoration still shows it", async () => {
    const owner = visitor();
    const { photo, store } = await createOwnedPhoto(testDb(), owner);
    const first = await succeededRestoration(testDb(), photo.id, store);
    const second = await succeededRestoration(testDb(), photo.id, store);

    await deleteRestoration({
      db: testDb(),
      store,
      owner,
      restorationId: first.id,
    });

    expect(await store.read(first.resultUrl ?? "")).toBeNull();
    expect(await store.read(photo.originalUrl)).not.toBeNull();
    expect(await store.read(second.resultUrl ?? "")).not.toBeNull();
  });

  it("returns not_found and deletes no blob for someone else's restoration", async () => {
    const { photo, store } = await createOwnedPhoto(testDb(), visitor());
    const restoration = await succeededRestoration(testDb(), photo.id, store);
    const del = vi.spyOn(store, "delete");

    const result = await deleteRestoration({
      db: testDb(),
      store,
      owner: visitor(),
      restorationId: restoration.id,
    });

    expect(result).toEqual({ ok: false, code: "not_found" });
    expect(del).not.toHaveBeenCalled();
    expect(await store.read(photo.originalUrl)).not.toBeNull();
  });

  it("throws if deleting blobs fails, after the rows are already gone", async () => {
    const owner = visitor();
    const { photo, store } = await createOwnedPhoto(testDb(), owner);
    const restoration = await succeededRestoration(testDb(), photo.id, store);
    const failing: ImageStore = Object.assign(Object.create(store), {
      delete: async () => {
        throw new Error("blob service down");
      },
    });

    await expect(
      deleteRestoration({
        db: testDb(),
        store: failing,
        owner,
        restorationId: restoration.id,
      }),
    ).rejects.toThrow("blob service down");

    // The rows went first, so a repeat finds nothing; the #18 cron removes
    // the blobs nothing points to.
    expect(
      await deleteRestoration({
        db: testDb(),
        store,
        owner,
        restorationId: restoration.id,
      }),
    ).toEqual({ ok: false, code: "not_found" });
  });
});
