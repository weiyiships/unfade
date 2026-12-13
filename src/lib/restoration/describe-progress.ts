import "server-only";
import type { ProviderName } from "./provider-names";
import { describeReplicateProgress } from "./replicate-provider";
import type { ProviderProgress } from "./types";

/**
 * Per-adapter readers of a stored provider job id (#73). They parse the id
 * only: no network, no credentials, so a view can be built for any row.
 * Adapters missing here (fake, selfhosted, gemini) report whole-job status
 * only, and their steps stay unknown rather than guessed.
 */
const READERS: Partial<
  Record<ProviderName, (providerJobId: string) => ProviderProgress | null>
> = {
  replicate: describeReplicateProgress,
};

export function describeProviderProgress(
  provider: ProviderName | null,
  providerJobId: string | null,
): ProviderProgress | null {
  if (!provider || !providerJobId) return null;
  return READERS[provider]?.(providerJobId) ?? null;
}
