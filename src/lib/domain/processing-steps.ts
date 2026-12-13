import { upscaleLabel } from "./image-dimensions";
import {
  OPTION_LABELS,
  type RestorationStep,
  type StepKind,
} from "./restoration-options";
import type { RestorationStatus } from "./restoration-status";

/**
 * Per-step processing feedback (#73). Only providers that really know which
 * step runs report it; everything else stays unknown. Never percentages or
 * time estimates: no provider reports real progress.
 */
export const STEP_STATUSES = [
  "queued",
  "processing",
  "completed",
  "failed",
] as const;
export type StepStatus = (typeof STEP_STATUSES)[number];

/** One selected step and where it stands, as the API returns it. */
export type StepProgress = RestorationStep & { status: StepStatus };

/**
 * Per-step status from the selected steps (in pipeline order) and the number
 * of steps a chained provider has still to start after the running one.
 * Returns null whenever that can't be told for sure: a provider without
 * per-step status (`remainingSteps` null), a job that hasn't reached the
 * provider, or numbers that don't fit the selected steps.
 *
 * A failed job marks the step that was running as failed.
 */
export function deriveStepProgress(
  steps: readonly RestorationStep[],
  jobStatus: RestorationStatus,
  remainingSteps: number | null,
): StepProgress[] | null {
  if (remainingSteps === null || !Number.isInteger(remainingSteps)) {
    return null;
  }
  if (remainingSteps < 0 || remainingSteps >= steps.length) return null;
  const current = steps.length - 1 - remainingSteps;

  let currentStatus: StepStatus;
  switch (jobStatus) {
    case "queued":
      return null;
    case "processing":
      currentStatus = "processing";
      break;
    case "failed":
      currentStatus = "failed";
      break;
    case "succeeded":
      if (remainingSteps !== 0) return null;
      currentStatus = "completed";
      break;
  }
  return steps.map((step, index) => ({
    ...step,
    status:
      index < current
        ? "completed"
        : index === current
          ? currentStatus
          : "queued",
  }));
}

/** "Face enhancement", "Upscale 4×". */
export function stepLabel(step: RestorationStep): string {
  return step.kind === "upscale"
    ? upscaleLabel(step.factor)
    : OPTION_LABELS[step.kind];
}

/** A step as the processing panel shows it; `status` null means unknown. */
export type ProcessingStepItem = {
  kind: StepKind;
  label: string;
  status: StepStatus | null;
};

function sameStep(a: RestorationStep, b: RestorationStep): boolean {
  if (a.kind !== b.kind) return false;
  return (
    a.kind !== "upscale" || (b.kind === "upscale" && a.factor === b.factor)
  );
}

/**
 * The requested steps with the server's per-step status, when the server
 * sent one for exactly these steps; otherwise every status is unknown.
 */
export function processingStepItems(
  requested: readonly RestorationStep[],
  progress: readonly StepProgress[] | null,
): ProcessingStepItem[] {
  const matches =
    progress !== null &&
    progress.length === requested.length &&
    progress.every((step, index) => sameStep(step, requested[index]));
  return requested.map((step, index) => ({
    kind: step.kind,
    label: stepLabel(step),
    status: matches ? progress[index].status : null,
  }));
}

/**
 * One line for the current stage. While processing: the running step and its
 * place when known, otherwise how many steps run. After a failure: the step
 * it stopped at, or nothing when that isn't known.
 */
export function processingStage(
  items: readonly ProcessingStepItem[],
  phase: "processing" | "failed",
): string {
  const total = items.length;
  if (total === 0) return "";
  if (phase === "failed") {
    const failed = items.findIndex((item) => item.status === "failed");
    return failed < 0
      ? ""
      : `Stopped at step ${failed + 1} of ${total}: ${items[failed].label}`;
  }
  const running = items.findIndex((item) => item.status === "processing");
  return running < 0
    ? `Processing ${total} ${total === 1 ? "step" : "steps"}`
    : `Step ${running + 1} of ${total}: ${items[running].label}`;
}
