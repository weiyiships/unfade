/** Every restoration adapter name, as stored in `restorations.provider` and read from RESTORATION_PROVIDER. */
export const PROVIDER_NAMES = [
  "fake",
  "replicate",
  "gemini",
  "selfhosted",
] as const;
export type ProviderName = (typeof PROVIDER_NAMES)[number];
