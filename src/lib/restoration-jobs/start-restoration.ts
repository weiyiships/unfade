import { findOwnedPhoto, type Owner } from "@/lib/db/ownership";
import {
  finishRestoration,
  insertQueuedRestoration,
  markStarted,
  parseStoredOptions,
} from "@/lib/db/restorations";
import type { DbClient } from "@/lib/db/types";
import { orderOptions } from "@/lib/domain/restoration-options";
import type { ProviderName } from "@/lib/restoration/provider-names";
import type { RestorationProvider } from "@/lib/restoration/types";
import type { ImageStore } from "@/lib/storage/image-store";
import type { RestorationOptionsInput } from "@/lib/validation/restoration-options";
import { type JobResult, toView } from "./restoration-view";
import { USER_MESSAGES } from "./user-messages";

/**
 * "Restore" (FR-2): creates a queued restoration for an owned photo and starts
 * the provider job. A start error leaves the row failed with a user-safe
 * message, so the client shows the retry state instead of an error page.
 * Options must already be validated; invalid ones throw a ZodError.
 */
export async function startRestoration(input: {
  db: DbClient;
  store: ImageStore;
  provider: RestorationProvider;
  providerName: ProviderName;
  owner: Owner;
  photoId: string;
  options: RestorationOptionsInput;
  now?: Date;
}): Promise<JobResult> {
  const { db } = input;
  const photo = await findOwnedPhoto(db, input.photoId, input.owner);
  if (!photo) return { ok: false, code: "not_found" };

  const queued = await insertQueuedRestoration(db, {
    photoId: photo.id,
    options: input.options,
  });

  let providerJobId: string;
  try {
    providerJobId = await input.provider.start({
      restorationId: queued.id,
      imageUrl: await input.store.providerUrl(photo.originalUrl),
      steps: orderOptions(parseStoredOptions(queued.optionsJson)),
    });
  } catch {
    const failed = await finishRestoration(
      db,
      queued.id,
      "queued",
      { status: "failed", error: USER_MESSAGES.startFailed },
      input.now ?? new Date(),
    );
    return { ok: true, restoration: toView(failed ?? queued) };
  }

  const started = await markStarted(db, queued.id, {
    providerJobId,
    provider: input.providerName,
  });
  return { ok: true, restoration: toView(started ?? queued) };
}
