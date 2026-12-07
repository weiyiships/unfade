/**
 * The only error text a user sees for a restoration. Provider messages can
 * mention models, hosts, or URLs, so they are never passed through.
 */
export const USER_MESSAGES = {
  startFailed: "We couldn't start the restoration. Please try again.",
  failed: "The restoration didn't work this time. Please try again.",
  timedOut: "The restoration took too long. Please try again.",
} as const;
