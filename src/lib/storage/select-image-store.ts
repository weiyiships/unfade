import "server-only";
import { z } from "zod";
import { BlobImageStore } from "./blob-image-store";
import { FakeImageStore } from "./fake-image-store";
import type { ImageStore } from "./image-store";

const STORE_NAMES = ["blob", "fake"] as const;

const envSchema = z.object({
  IMAGE_STORE: z.enum(STORE_NAMES).default("blob"),
});

// One fake per server process, so every request sees the same images. Kept
// on globalThis: `next dev` gives each route its own copy of this module, and
// the upload route and POST /api/photos must share one store (#20).
const FAKE_KEY = Symbol.for("unfade.fakeImageStore");
const holder = globalThis as { [FAKE_KEY]?: FakeImageStore };

export function selectImageStore(
  env: Record<string, string | undefined>,
): ImageStore {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`IMAGE_STORE must be one of ${STORE_NAMES.join(", ")}`);
  }
  if (parsed.data.IMAGE_STORE === "fake") {
    holder[FAKE_KEY] ??= new FakeImageStore();
    return holder[FAKE_KEY];
  }
  return new BlobImageStore();
}
