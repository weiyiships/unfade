import type { ImageSize } from "@/lib/domain/image-dimensions";
import type { RestorationStep } from "@/lib/domain/restoration-options";

export type RestorationJob = {
  restorationId: string;
  imageUrl: string;
  steps: RestorationStep[];
  /**
   * Which restoration of this photo it is, from 1. Real providers ignore it;
   * the fake can fail only the first one, for the e2e retry path (#20).
   */
  attempt: number;
  /**
   * The original photo's pixel size, as stored with the photo. Real providers
   * ignore it; the fake returns an image of this size times the upscale
   * factor, so dimension tests and e2e are meaningful (#70).
   */
  inputSize: ImageSize;
};

export type ProviderStatus =
  /**
   * `providerJobId` is set when the provider moved on to the next step of a
   * chained job: the caller must store it and poll it from now on.
   */
  | { status: "processing"; providerJobId?: string }
  | { status: "succeeded"; outputUrl: string }
  | { status: "failed"; error: string };

/**
 * What a provider job id says about a chained job's progress: how many
 * selected steps are still to start after the running one. Only adapters that
 * run one model per step (Replicate) can tell (#73).
 */
export type ProviderProgress = { remainingSteps: number };

/** A downloaded output image. Never hand the provider's URL to the client. */
export type ProviderOutput = {
  body: ReadableStream<Uint8Array>;
  contentType: OutputContentType;
};

export const OUTPUT_CONTENT_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;
export type OutputContentType = (typeof OUTPUT_CONTENT_TYPES)[number];

/** The bare media type if it's one we store, otherwise null. */
export function outputContentType(
  header: string | null,
): OutputContentType | null {
  const type = header?.split(";")[0].trim().toLowerCase();
  return OUTPUT_CONTENT_TYPES.find((t) => t === type) ?? null;
}

/**
 * All methods may throw a `ProviderError`. `retryable: true` (network, 429,
 * 5xx, timeout) means "no answer yet": keep the job as it is and poll again.
 * `retryable: false` means the job can't go on: mark it failed.
 *
 * `getStatus` may start the next paid step of a chained job, so only one
 * request at a time may call it for a given job (CLAUDE.md decision 2).
 */
export interface RestorationProvider {
  start(job: RestorationJob): Promise<string>;
  getStatus(providerJobId: string): Promise<ProviderStatus>;
  /**
   * Downloads a `succeeded` output so the caller can copy it into our storage
   * (CLAUDE.md decision 5). Output URLs may need the provider's credentials,
   * which only the adapter holds.
   */
  fetchOutput(outputUrl: string): Promise<ProviderOutput>;
}
