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

export interface RestorationProvider {
  start(job: RestorationJob): Promise<string>;
  getStatus(providerJobId: string): Promise<ProviderStatus>;
}
