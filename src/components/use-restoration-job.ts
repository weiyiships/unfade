"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { StepProgress } from "@/lib/domain/processing-steps";
import {
  USER_MESSAGE_NEXT_STEPS,
  USER_MESSAGES,
} from "@/lib/restoration-jobs/user-messages";
import type { RestorationOptionsInput } from "@/lib/validation/restoration-options";
import {
  apiErrorSchema,
  type RestorationView,
  restorationResponseSchema,
} from "@/lib/validation/restoration-view";

/** How often the client polls a running job (CLAUDE.md decision 4: 2 to 3 s). */
export const POLL_INTERVAL_MS = 2_500;
// The server fails a job after 10 minutes. If the server can't be reached at
// all, stop a little after that instead of polling forever.
const GIVE_UP_AFTER_MS = 11 * 60 * 1000;

export const CLIENT_MESSAGES = {
  gone: "This restoration is no longer available. Please try again.",
  offline: "You're offline. Please try again.",
  serverUnreachable: "We couldn't reach the Unfade server. Please try again.",
  noResult: "We couldn't load the restored photo. Please try again.",
} as const;

const CLIENT_MESSAGE_NEXT_STEPS: Record<
  (typeof CLIENT_MESSAGES)[keyof typeof CLIENT_MESSAGES],
  string
> = {
  [CLIENT_MESSAGES.gone]:
    "Reload the page. If the photo is gone, upload it again to start over.",
  [CLIENT_MESSAGES.offline]:
    "Check your internet connection, then select Retry. Your photo and options are kept.",
  [CLIENT_MESSAGES.serverUnreachable]:
    "The server isn't responding. Wait a minute, then select Retry. Your photo and options are kept.",
  [CLIENT_MESSAGES.noResult]:
    "Select Retry to run the same options on the same photo.",
};

/**
 * The next step to suggest for a known failure message (#73), or null for
 * one we don't know (such as the rate limit, which already says when).
 */
export function errorNextStep(message: string): string | null {
  const known: Record<string, string> = {
    ...USER_MESSAGE_NEXT_STEPS,
    ...CLIENT_MESSAGE_NEXT_STEPS,
  };
  return Object.hasOwn(known, message) ? known[message] : null;
}

export type JobState =
  | { phase: "idle" }
  | { phase: "starting" }
  | { phase: "running"; restoration: RestorationView }
  | { phase: "succeeded"; restoration: RestorationView }
  /** `steps`: the server's per-step status for the failed run, if known (#73). */
  | { phase: "failed"; message: string; steps?: StepProgress[] | null };

/** A finished job: what `onSettled` receives. */
export type SettledJob = Extract<JobState, { phase: "succeeded" | "failed" }>;

/**
 * The failure message for a request that got no answer. Read at the moment of
 * failure: only a browser that reports it is offline blames the connection.
 */
function noAnswerMessage():
  typeof CLIENT_MESSAGES.offline | typeof CLIENT_MESSAGES.serverUnreachable {
  return typeof navigator !== "undefined" && navigator.onLine === false
    ? CLIENT_MESSAGES.offline
    : CLIENT_MESSAGES.serverUnreachable;
}

function isSettled(state: JobState): state is SettledJob {
  return state.phase === "succeeded" || state.phase === "failed";
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function toState(restoration: RestorationView): JobState {
  switch (restoration.status) {
    case "succeeded":
      return { phase: "succeeded", restoration };
    case "failed":
      return {
        phase: "failed",
        message: restoration.error ?? USER_MESSAGES.startUnknown,
        steps: restoration.steps,
      };
    default:
      return { phase: "running", restoration };
  }
}

/**
 * Starts a restoration and polls it until it finishes (FR-2: progress without
 * a refresh). Starting again abandons the previous job's polling.
 * `onSettled` is called once when the current job succeeds or fails.
 */
export function useRestorationJob(
  photoId: string,
  { onSettled }: { onSettled?: (job: SettledJob) => void } = {},
) {
  const [state, setJobState] = useState<JobState>({ phase: "idle" });
  const settledListener = useRef(onSettled);
  useEffect(() => {
    settledListener.current = onSettled;
  }, [onSettled]);
  const setState = useCallback((next: JobState) => {
    setJobState(next);
    if (isSettled(next)) settledListener.current?.(next);
  }, []);
  // Each start gets a new run number; answers for an older run are ignored.
  const run = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(
    () => () => {
      run.current += 1;
      clearTimeout(timer.current);
    },
    [],
  );

  const poll = useCallback(
    async (current: number, id: string, giveUpAt: number): Promise<void> => {
      let response: Response | null = null;
      try {
        response = await fetch(`/api/restorations/${id}`, {
          cache: "no-store",
        });
      } catch {
        // Network blip: try again on the next tick.
      }
      if (current !== run.current) return;

      if (response?.status === 404) {
        setState({ phase: "failed", message: CLIENT_MESSAGES.gone });
        return;
      }
      if (response?.ok) {
        const parsed = restorationResponseSchema.safeParse(
          await readJson(response),
        );
        if (current !== run.current) return;
        if (parsed.success) {
          const next = toState(parsed.data.restoration);
          setState(next);
          if (next.phase !== "running") return;
        }
      }
      if (Date.now() > giveUpAt) {
        // Blame the connection only if the last attempt got no answer; a
        // server that kept answering with errors is not unreachable.
        setState({
          phase: "failed",
          message: response ? USER_MESSAGES.startUnknown : noAnswerMessage(),
        });
        return;
      }
      timer.current = setTimeout(
        () => void poll(current, id, giveUpAt),
        POLL_INTERVAL_MS,
      );
    },
    [setState],
  );

  const start = useCallback(
    async (options: RestorationOptionsInput): Promise<void> => {
      run.current += 1;
      const current = run.current;
      clearTimeout(timer.current);
      setState({ phase: "starting" });

      let response: Response;
      try {
        response = await fetch("/api/restorations", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ photoId, options }),
        });
      } catch {
        if (current === run.current) {
          setState({ phase: "failed", message: noAnswerMessage() });
        }
        return;
      }
      const body = await readJson(response);
      if (current !== run.current) return;

      const created = restorationResponseSchema.safeParse(body);
      if (response.ok && created.success) {
        const next = toState(created.data.restoration);
        setState(next);
        if (next.phase === "running") {
          timer.current = setTimeout(
            () =>
              void poll(
                current,
                created.data.restoration.id,
                Date.now() + GIVE_UP_AFTER_MS,
              ),
            POLL_INTERVAL_MS,
          );
        }
        return;
      }
      if (response.status === 404) {
        // The photo is gone, as for a poll 404 (e.g. a visitor photo cleaned
        // after 24 h).
        setState({ phase: "failed", message: CLIENT_MESSAGES.gone });
        return;
      }
      // Only a 400 (the options error) and a 429 (the rate limit) carry a
      // message meant for the user.
      const apiError = apiErrorSchema.safeParse(body);
      setState({
        phase: "failed",
        message:
          (response.status === 400 || response.status === 429) &&
          apiError.success
            ? apiError.data.error.message
            : USER_MESSAGES.startUnknown,
      });
    },
    [photoId, poll, setState],
  );

  return { state, start };
}
