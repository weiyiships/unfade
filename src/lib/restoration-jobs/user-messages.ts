/**
 * The only error text a user sees for a restoration. Provider messages can
 * mention models, hosts, or URLs, so they are never passed through.
 */
export const USER_MESSAGES = {
  /**
   * Legacy: rows saved before #127 store exactly this text for every start
   * failure, so it keeps a next step. New failures use the three below.
   */
  startFailed: "We couldn't start the restoration. Please try again.",
  /** A retryable ProviderError: network failure, HTTP 429 or 5xx. */
  startUnavailable:
    "The restoration service is busy or unavailable right now. Please try again in a minute.",
  /** A non-retryable ProviderError: the service answered and refused the job. */
  startRefused:
    "The restoration service couldn't process this restoration. Please try again.",
  /**
   * Any other start error, or a processing row with no provider job. The
   * client also uses it for a failed row with no error text and when polling
   * gives up after the server answered with errors.
   */
  startUnknown: "Something went wrong on our side. Please try again.",
  failed: "The restoration didn't work this time. Please try again.",
  timedOut: "The restoration took too long. Please try again.",
} as const;

/**
 * What to do next after each failure above (#73). Retry reruns the same
 * photo with the same options, so the copy can promise that.
 */
export const USER_MESSAGE_NEXT_STEPS: Record<
  (typeof USER_MESSAGES)[keyof typeof USER_MESSAGES],
  string
> = {
  [USER_MESSAGES.startFailed]:
    "Select Retry to run the same options on the same photo. Your photo and options are kept.",
  [USER_MESSAGES.startUnavailable]:
    "Wait a minute, then select Retry. Your photo and options are kept.",
  [USER_MESSAGES.startRefused]:
    "Select Retry to run the same options on the same photo. If it fails again, try fewer options.",
  [USER_MESSAGES.startUnknown]:
    "Select Retry. Your photo and options are kept.",
  [USER_MESSAGES.failed]:
    "Select Retry to run the same options on the same photo. If it fails again, try fewer options.",
  [USER_MESSAGES.timedOut]:
    "The service may be busy. Wait a minute, then select Retry. Fewer options finish sooner.",
};
