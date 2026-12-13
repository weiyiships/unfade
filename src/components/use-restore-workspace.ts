"use client";

import { useCallback, useMemo, useReducer, useRef } from "react";
import {
  type ProcessingStepItem,
  processingStage,
  processingStepItems,
} from "@/lib/domain/processing-steps";
import { orderOptions } from "@/lib/domain/restoration-options";
import {
  initialWorkspace,
  isStale,
  primaryAction,
  startableOptions,
  statusMessage,
  validationError,
  type WorkspaceResult,
  type WorkspaceStatus,
  workspaceReducer,
} from "@/lib/domain/workspace-state";
import type {
  RestorationOptions,
  RestorationOptionsInput,
} from "@/lib/validation/restoration-options";
import {
  CLIENT_MESSAGES,
  errorNextStep,
  type JobState,
  type SettledJob,
  useRestorationJob,
} from "./use-restoration-job";

export type RestoreWorkspace = {
  status: WorkspaceStatus;
  /** What the options picker shows; may be an invalid (empty) selection. */
  pendingOptions: RestorationOptionsInput;
  /** The options of the shown result, or null before the first result. */
  appliedOptions: RestorationOptions | null;
  /** The latest successful result; kept through reruns and failures. */
  result: WorkspaceResult | null;
  /** The one button that restores, applies changes, or retries. */
  primaryAction: { label: string; disabled: boolean; onClick: () => void };
  setOptions: (options: RestorationOptionsInput) => void;
  /** Set only after an attempt to apply an invalid selection. */
  validationError: string | null;
  /** The failed run's message, while `status` is "failed". */
  error: string | null;
  /** A result is shown but doesn't reflect the selected options. */
  isStale: boolean;
  /** For the live status region: one message per state, or "". */
  statusMessage: string;
  /** The options can't change while a run is in flight. */
  optionsDisabled: boolean;
  /** A run is starting or running (#73). */
  isProcessing: boolean;
  /**
   * Export and download wait for the run in flight, though the earlier result
   * stays on screen (#73).
   */
  exportDisabled: boolean;
  /**
   * The running or failed run's steps in pipeline order (#73). A status is
   * null when the provider doesn't report per-step status. Empty when no run
   * is in flight, and after a failure whose failed step isn't known.
   */
  steps: ProcessingStepItem[];
  /** One line for the current stage, e.g. "Step 2 of 3: Face enhancement", or "". */
  stage: string;
  /** What to do next after a known failure, while `status` is "failed". */
  errorNextStep: string | null;
  /**
   * Show a saved result, or only the original with null, and its options as
   * the applied ones. Starts no job and keeps the pending options (#75).
   * Ignored while processing.
   */
  showResult: (
    result: WorkspaceResult | null,
    appliedOptions: RestorationOptions | null,
  ) => void;
};

/** The server's per-step status for the current run, if it sent one. */
function serverSteps(job: JobState) {
  if (job.phase === "running") return job.restoration.steps;
  if (job.phase === "failed") return job.steps ?? null;
  return null;
}

/**
 * The restore workspace (#69): the pure `workspaceReducer` driven by the
 * polling `useRestorationJob`. A ref guards against a second start before
 * React re-renders, so two clicks in the same tick send one request.
 */
export function useRestoreWorkspace(photoId: string): RestoreWorkspace {
  const [state, dispatch] = useReducer(
    workspaceReducer,
    undefined,
    initialWorkspace,
  );
  const inFlight = useRef(false);

  const onSettled = useCallback((job: SettledJob) => {
    inFlight.current = false;
    if (job.phase === "failed") {
      dispatch({ type: "failed", message: job.message });
      return;
    }
    const imageUrl = job.restoration.resultImageUrl;
    dispatch(
      imageUrl
        ? {
            type: "succeeded",
            result: { id: job.restoration.id, imageUrl },
          }
        : { type: "failed", message: CLIENT_MESSAGES.noResult },
    );
  }, []);
  const { start, state: job } = useRestorationJob(photoId, { onSettled });

  const { status, requested } = state;
  const progress = serverSteps(job);
  const feedback = useMemo(() => {
    if (!requested || (status !== "processing" && status !== "failed")) {
      return { steps: [], stage: "" };
    }
    const items = processingStepItems(orderOptions(requested), progress);
    if (
      status === "failed" &&
      !items.some((item) => item.status === "failed")
    ) {
      return { steps: [], stage: "" };
    }
    return { steps: items, stage: processingStage(items, status) };
  }, [status, requested, progress]);

  const startable = useMemo(() => startableOptions(state), [state]);
  const onClick = useCallback(() => {
    if (inFlight.current) return;
    // Refused starts still go to the reducer: an empty selection records the
    // attempt, so its validation message shows.
    dispatch({ type: "start" });
    if (!startable) return;
    inFlight.current = true;
    void start(startable);
  }, [start, startable]);

  const setOptions = useCallback(
    (options: RestorationOptionsInput) => dispatch({ type: "edit", options }),
    [],
  );

  const showResult = useCallback(
    (result: WorkspaceResult | null, applied: RestorationOptions | null) =>
      dispatch({ type: "show", result, applied }),
    [],
  );

  return {
    status: state.status,
    pendingOptions: state.pending,
    appliedOptions: state.applied,
    result: state.result,
    primaryAction: { ...primaryAction(state), onClick },
    setOptions,
    validationError: validationError(state),
    error: state.status === "failed" ? state.error : null,
    isStale: isStale(state),
    statusMessage: statusMessage(state),
    optionsDisabled: state.status === "processing",
    isProcessing: state.status === "processing",
    exportDisabled: state.status === "processing",
    steps: feedback.steps,
    stage: feedback.stage,
    errorNextStep:
      state.status === "failed" && state.error
        ? errorNextStep(state.error)
        : null,
    showResult,
  };
}
