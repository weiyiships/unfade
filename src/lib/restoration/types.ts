import type { RestorationStep } from "@/lib/domain/restoration-options";

export type RestorationJob = {
  restorationId: string;
  imageUrl: string;
  steps: RestorationStep[];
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
 * Both methods may throw a `ProviderError`. `retryable: true` (network, 429,
 * 5xx, timeout) means "no answer yet": keep the job as it is and poll again.
 * `retryable: false` means the job can't go on: mark it failed.
 *
 * `getStatus` may start the next paid step of a chained job, so only one
 * request at a time may call it for a given job (CLAUDE.md decision 2).
 */
export interface RestorationProvider {
  start(job: RestorationJob): Promise<string>;
  getStatus(providerJobId: string): Promise<ProviderStatus>;
}
