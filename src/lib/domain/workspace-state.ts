import {
  NO_OPTIONS_MESSAGE,
  type RestorationOptions,
  type RestorationOptionsInput,
  restorationOptionsSchema,
} from "@/lib/validation/restoration-options";

/**
 * The restore workspace's processing state (#69).
 *
 * - `idle`: no result yet and nothing running.
 * - `dirty`: a result is shown, and the pending options differ from the ones
 *   that made it.
 * - `processing`: a restoration is starting or running.
 * - `completed`: a result is shown and the pending options made it.
 * - `failed`: the last run failed. Any earlier result stays shown.
 */
export type WorkspaceStatus =
  "idle" | "dirty" | "processing" | "completed" | "failed";

export type WorkspaceResult = { id: string; imageUrl: string };

export type WorkspaceState = {
  status: WorkspaceStatus;
  /** What the picker shows: the next run's options, maybe invalid. */
  pending: RestorationOptionsInput;
  /** The options of the result on screen. */
  applied: RestorationOptions | null;
  /** The options of the running or last attempted run. */
  requested: RestorationOptions | null;
  /** The latest successful result. It survives reruns and failures. */
  result: WorkspaceResult | null;
  /** The last run's failure message, while `failed`. */
  error: string | null;
  /** The user tried to start with the current pending options. */
  attempted: boolean;
};

export type WorkspaceEvent =
  | { type: "edit"; options: RestorationOptionsInput }
  | { type: "start" }
  | { type: "succeeded"; result: WorkspaceResult }
  | { type: "failed"; message: string }
  /**
   * Show a saved result (or, with null, only the original) and the options
   * that made it, without starting a job (#75 history). Pending options stay.
   */
  | {
      type: "show";
      result: WorkspaceResult | null;
      applied: RestorationOptions | null;
    };

export type PrimaryAction = { label: string; disabled: boolean };

export const PRIMARY_LABELS = {
  restore: "Restore photo",
  apply: "Apply changes",
  processing: "Processing…",
  retry: "Retry",
} as const;

export const STATUS_MESSAGES = {
  firstRun: "Restoring your photo… This usually takes under a minute.",
  rerun: "Restoring with your new options…",
  ready: "Your restored photo is ready.",
} as const;

export function initialWorkspace(): WorkspaceState {
  return {
    status: "idle",
    pending: {},
    applied: null,
    requested: null,
    result: null,
    error: null,
    attempted: false,
  };
}

function parse(options: RestorationOptionsInput): RestorationOptions | null {
  const parsed = restorationOptionsSchema.safeParse(options);
  return parsed.success ? parsed.data : null;
}

/**
 * Whether two selections mean the same run, after the schema defaults
 * (general restoration on, upscale off). An invalid selection matches nothing.
 */
export function sameOptions(
  a: RestorationOptionsInput | null,
  b: RestorationOptionsInput | null,
): boolean {
  const left = a && parse(a);
  const right = b && parse(b);
  if (!left || !right) return false;
  return (
    left.restore === right.restore &&
    left.faces === right.faces &&
    left.colorize === right.colorize &&
    left.upscale === right.upscale
  );
}

/** The resting status once nothing runs and no failure is shown. */
function settled(state: WorkspaceState): WorkspaceStatus {
  if (!state.result) return "idle";
  return sameOptions(state.pending, state.applied) ? "completed" : "dirty";
}

/**
 * The options a start would run with now, or null when a start is refused:
 * while processing, with nothing chosen, or when the shown result already
 * used these options.
 */
export function startableOptions(
  state: WorkspaceState,
): RestorationOptions | null {
  if (state.status === "processing" || state.status === "completed") {
    return null;
  }
  return parse(state.pending);
}

export function workspaceReducer(
  state: WorkspaceState,
  event: WorkspaceEvent,
): WorkspaceState {
  switch (event.type) {
    case "edit": {
      if (state.status === "processing") return state;
      const next = {
        ...state,
        pending: event.options,
        error: null,
        attempted: false,
      };
      return { ...next, status: settled(next) };
    }
    case "start": {
      if (state.status === "processing" || state.status === "completed") {
        return state;
      }
      const options = parse(state.pending);
      if (!options) {
        return state.attempted ? state : { ...state, attempted: true };
      }
      return {
        ...state,
        status: "processing",
        requested: options,
        error: null,
        attempted: false,
      };
    }
    case "succeeded": {
      if (state.status !== "processing") return state;
      const next = {
        ...state,
        result: event.result,
        applied: state.requested,
      };
      return { ...next, status: settled(next) };
    }
    case "failed": {
      if (state.status !== "processing") return state;
      return { ...state, status: "failed", error: event.message };
    }
    case "show": {
      if (state.status === "processing") return state;
      const next = {
        ...state,
        result: event.result,
        applied: event.result ? event.applied : null,
        error: null,
      };
      return { ...next, status: settled(next) };
    }
  }
}

/** The empty-selection message, only after an attempt to apply it. */
export function validationError(state: WorkspaceState): string | null {
  return state.attempted && parse(state.pending) === null
    ? NO_OPTIONS_MESSAGE
    : null;
}

export function primaryAction(state: WorkspaceState): PrimaryAction {
  switch (state.status) {
    case "processing":
      return { label: PRIMARY_LABELS.processing, disabled: true };
    case "failed":
      return { label: PRIMARY_LABELS.retry, disabled: false };
    case "completed":
      return { label: PRIMARY_LABELS.apply, disabled: true };
    case "dirty":
      return { label: PRIMARY_LABELS.apply, disabled: false };
    case "idle":
      // Enabled even with nothing chosen, so trying shows why it can't run.
      return { label: PRIMARY_LABELS.restore, disabled: false };
  }
}

/** The result on screen doesn't reflect the selected options. */
export function isStale(state: WorkspaceState): boolean {
  if (!state.result) return false;
  if (state.status !== "dirty" && state.status !== "failed") return false;
  return !sameOptions(state.pending, state.applied);
}

/**
 * The live status line: one message per state, empty when a failure alert or
 * a validation error speaks instead.
 */
export function statusMessage(state: WorkspaceState): string {
  if (validationError(state)) return "";
  switch (state.status) {
    case "processing":
      return state.result ? STATUS_MESSAGES.rerun : STATUS_MESSAGES.firstRun;
    case "completed":
      return STATUS_MESSAGES.ready;
    default:
      return "";
  }
}
