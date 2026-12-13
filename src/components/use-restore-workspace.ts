"use client";

import { useCallback, useMemo, useReducer, useRef } from "react";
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
  const { start } = useRestorationJob(photoId, { onSettled });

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
    showResult,
  };
}
