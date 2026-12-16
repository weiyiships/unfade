import { findOwnedPhoto, type Owner } from "@/lib/db/ownership";
import {
  countPhotoRestorations,
  finishRestoration,
  insertQueuedRestoration,
  markStarted,
  parseStoredOptions,
} from "@/lib/db/restorations";
import type { DbClient } from "@/lib/db/types";
import { orderOptions } from "@/lib/domain/restoration-options";
import { logError } from "@/lib/log";
import { ProviderError } from "@/lib/restoration/provider-error";
import type { ProviderName } from "@/lib/restoration/provider-names";
import type { RestorationProvider } from "@/lib/restoration/types";
import type { ImageStore } from "@/lib/storage/image-store";
import type { RestorationOptionsInput } from "@/lib/validation/restoration-options";
import type { RateLimitResult } from "@/lib/db/rate-limits";
import { type StartResult, toView } from "./restoration-view";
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
  /**
   * Takes a slot from the caller's rate limit (FR-2, #19). Runs only for an
   * owned photo, and before any row or provider call, so neither invalid
   * requests nor refused ones cost anything.
   */
  checkLimit: () => Promise<RateLimitResult>;
  now?: Date;
}): Promise<StartResult> {
  const { db } = input;
  const photo = await findOwnedPhoto(db, input.photoId, input.owner);
  if (!photo) return { ok: false, code: "not_found" };

  const limit = await input.checkLimit();
  if (!limit.ok) {
    return {
      ok: false,
      code: "rate_limited",
      retryAfterSeconds: limit.retryAfterSeconds,
    };
  }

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
      attempt: await countPhotoRestorations(db, photo.id),
      inputSize: { width: photo.width, height: photo.height },
    });
  } catch (error) {
    // Only a retryable ProviderError is evidence of an outage, and it is
    // expected and transient, so it isn't logged. Anything else (presign,
    // database, a bug, or a refused job such as a revoked token) is likely a
    // fault on our side, so log it.
    if (!(error instanceof ProviderError && error.retryable))
      logError("restorations.start_job", error);
    const failed = await finishRestoration(
      db,
      queued.id,
      "queued",
      { status: "failed", error: startErrorMessage(error) },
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

function startErrorMessage(error: unknown): string {
  if (!(error instanceof ProviderError)) return USER_MESSAGES.startUnknown;
  return error.retryable
    ? USER_MESSAGES.startUnavailable
    : USER_MESSAGES.startRefused;
}
