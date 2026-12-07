import { randomUUID } from "node:crypto";
import { vi } from "vitest";
import type { Owner } from "@/lib/db/ownership";
import { photos } from "@/lib/db/schema";
import type { DbClient } from "@/lib/db/types";
import type {
  ProviderOutput,
  ProviderStatus,
  RestorationProvider,
} from "@/lib/restoration/types";
import { FakeImageStore } from "@/lib/storage/fake-image-store";

export const visitor = (): Owner => ({
  kind: "visitor",
  visitorId: randomUUID(),
});

export const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

/** A photo owned by `owner`, with its original in `store`. */
export async function createOwnedPhoto(
  db: DbClient,
  owner: Owner,
  store = new FakeImageStore(),
) {
  const originalUrl = `https://blob.example/originals/${randomUUID()}.jpg`;
  store.seed(originalUrl, PNG, "image/jpeg");
  const [photo] = await db
    .insert(photos)
    .values({
      originalUrl,
      fileName: "grandma.jpg",
      width: 640,
      height: 480,
      userId: owner.kind === "user" ? owner.userId : null,
      visitorSessionId: owner.kind === "visitor" ? owner.visitorId : null,
    })
    .returning();
  if (!photo) throw new Error("Photo insert returned nothing");
  return { photo, store };
}

/** A provider whose answers each test scripts. Every method is a spy. */
export function stubProvider(overrides: Partial<RestorationProvider> = {}) {
  return {
    start: vi.fn(overrides.start ?? (async (): Promise<string> => "job-1")),
    getStatus: vi.fn(
      overrides.getStatus ??
        (async (): Promise<ProviderStatus> => ({ status: "processing" })),
    ),
    fetchOutput: vi.fn(
      overrides.fetchOutput ??
        (async (): Promise<ProviderOutput> => ({
          body: new Blob([PNG]).stream(),
          contentType: "image/png",
        })),
    ),
  };
}
