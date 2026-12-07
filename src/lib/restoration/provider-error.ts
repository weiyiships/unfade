/**
 * A provider call that didn't produce an answer. `retryable` errors (network,
 * HTTP 429, 5xx) must not fail the restoration: the next poll tries again.
 * Messages never include tokens or image URLs.
 */
export class ProviderError extends Error {
  readonly retryable: boolean;

  constructor(message: string, options: { retryable: boolean }) {
    super(message);
    this.name = "ProviderError";
    this.retryable = options.retryable;
  }
}
