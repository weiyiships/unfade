"use client";

import { useId, useState } from "react";
import {
  type RestorationOptions,
  type RestorationOptionsInput,
  restorationOptionsSchema,
} from "@/lib/validation/restoration-options";
import { RestorationOptionsPicker } from "./restoration-options-picker";
import { type JobState, useRestorationJob } from "./use-restoration-job";

const PROGRESS: Record<JobState["phase"], string> = {
  idle: "",
  starting: "Starting the restoration…",
  running: "Restoring your photo… This usually takes under a minute.",
  succeeded: "Your restored photo is ready.",
  failed: "",
};

/**
 * Restore an uploaded photo: choose options, start the job, follow its
 * progress, retry on failure, and see the result (FR-2, FR-3).
 */
export function RestorePanel({ photoId }: { photoId: string }) {
  const headingId = useId();
  const [options, setOptions] = useState<RestorationOptionsInput>({});
  const [parsed, setParsed] = useState<RestorationOptions | null>(() =>
    restorationOptionsSchema.parse({}),
  );
  // What the last attempt asked for, so "Try again" repeats it exactly.
  const [lastOptions, setLastOptions] = useState<RestorationOptions | null>(
    null,
  );
  const { state, start } = useRestorationJob(photoId);
  const busy = state.phase === "starting" || state.phase === "running";

  function restore(chosen: RestorationOptions) {
    setLastOptions(chosen);
    void start(chosen);
  }

  return (
    <section aria-labelledby={headingId} className="flex w-full flex-col gap-4">
      <h2 id={headingId} className="text-lg font-semibold">
        Restore this photo
      </h2>

      <RestorationOptionsPicker
        value={options}
        disabled={busy}
        onChange={(next, nextParsed) => {
          setOptions(next);
          setParsed(nextParsed);
        }}
      />

      <button
        type="button"
        className="bg-foreground text-background focus-visible:outline-foreground min-h-11 rounded-lg px-4 text-base font-medium focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
        disabled={busy || parsed === null}
        onClick={() => parsed && restore(parsed)}
      >
        Restore
      </button>

      <p role="status" aria-live="polite" className="text-sm">
        {PROGRESS[state.phase]}
      </p>

      {state.phase === "failed" && (
        <div
          role="alert"
          className="border-danger/40 text-danger flex flex-col gap-3 rounded-lg border p-3 text-sm"
        >
          <p>{state.message}</p>
          {lastOptions && (
            <button
              type="button"
              className="border-foreground/30 text-foreground focus-visible:outline-foreground min-h-11 self-start rounded-lg border px-4 font-medium focus-visible:outline-2 focus-visible:outline-offset-2"
              onClick={() => restore(lastOptions)}
            >
              Try again
            </button>
          )}
        </div>
      )}

      {state.phase === "succeeded" && state.restoration.resultImageUrl && (
        // A plain img, not next/image: the optimizer would fetch the image
        // server-side without the owner's cookie and get a 404.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={state.restoration.resultImageUrl}
          alt="Restored photo"
          className="h-auto w-full rounded-lg"
        />
      )}
    </section>
  );
}
