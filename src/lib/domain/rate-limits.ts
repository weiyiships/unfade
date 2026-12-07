export type RateLimitRule = { limit: number; windowMs: number };

/** Server-side limits (PRD FR-2 and FR-7). Sliding windows, not clock hours. */
export const RATE_LIMITS = {
  restorations: { limit: 10, windowMs: 60 * 60 * 1000 },
  login: { limit: 5, windowMs: 15 * 60 * 1000 },
} as const satisfies Record<string, RateLimitRule>;

export type RateLimitBucket = keyof typeof RATE_LIMITS;
export const RATE_LIMIT_BUCKETS = [
  "restorations",
  "login",
] as const satisfies readonly RateLimitBucket[];

/** Seconds until the oldest hit still in the window expires (at least 1). */
export function retryAfterSeconds(
  hits: readonly Date[],
  now: Date,
  rule: RateLimitRule,
): number {
  const windowStart = now.getTime() - rule.windowMs;
  const inWindow = hits
    .map((hit) => hit.getTime())
    .filter((t) => t > windowStart);
  if (inWindow.length === 0) return 1;
  const oldest = Math.min(...inWindow);
  return Math.max(
    1,
    Math.ceil((oldest + rule.windowMs - now.getTime()) / 1000),
  );
}

const minutesText = (retryAfter: number) => {
  const minutes = Math.max(1, Math.ceil(retryAfter / 60));
  return `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
};

export function restorationLimitMessage(retryAfter: number): string {
  const { limit } = RATE_LIMITS.restorations;
  return `You've reached the limit of ${limit} restorations an hour. Try again in ${minutesText(retryAfter)}.`;
}

/** Generic on purpose: it doesn't say whether the email has an account. */
export function loginLimitMessage(retryAfter: number): string {
  return `Too many login attempts. Try again in ${minutesText(retryAfter)}.`;
}
