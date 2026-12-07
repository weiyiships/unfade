export const RESTORATION_STATUSES = [
  "queued",
  "processing",
  "succeeded",
  "failed",
] as const;
export type RestorationStatus = (typeof RESTORATION_STATUSES)[number];

export type TransitionResult =
  { ok: true; status: RestorationStatus } | { ok: false; error: string };

/** Every allowed move. The only place status rules live (CLAUDE.md decision 4). */
const ALLOWED: Record<RestorationStatus, readonly RestorationStatus[]> = {
  queued: ["processing", "failed"],
  processing: ["succeeded", "failed"],
  succeeded: [],
  failed: ["queued"], // retry reuses the uploaded photo
};

export function transition(
  from: RestorationStatus,
  to: RestorationStatus,
): TransitionResult {
  if (from === to || ALLOWED[from].includes(to))
    return { ok: true, status: to };
  return {
    ok: false,
    error: `Cannot move a restoration from ${from} to ${to}`,
  };
}

export function isTerminal(status: RestorationStatus): boolean {
  return status === "succeeded" || status === "failed";
}

/**
 * How long a job may run before a poll fails it (FR-2 "times out"). Long
 * enough for a four-step Replicate chain with cold starts, and well inside
 * the 1 hour before Replicate's output URLs expire.
 */
export const RESTORATION_TIMEOUT_MS = 10 * 60 * 1000;

export function hasTimedOut(createdAt: Date, now: Date): boolean {
  return now.getTime() - createdAt.getTime() > RESTORATION_TIMEOUT_MS;
}
