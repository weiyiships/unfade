/**
 * The only error text a user sees for a restoration. Provider messages can
 * mention models, hosts, or URLs, so they are never passed through.
 */
export const USER_MESSAGES = {
  startFailed: "We couldn't start the restoration. Please try again.",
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
    "The restoration service isn't responding right now. Wait a minute, then select Retry. Your photo and options are kept.",
  [USER_MESSAGES.failed]:
    "Select Retry to run the same options on the same photo. If it fails again, try fewer options.",
  [USER_MESSAGES.timedOut]:
    "The service may be busy. Wait a minute, then select Retry. Fewer options finish sooner.",
};
