"use client";

import { useId, useState } from "react";
import {
  type RestorationOptions,
  type RestorationOptionsInput,
  restorationOptionsSchema,
} from "@/lib/validation/restoration-options";
import { CompareImages } from "./compare-images";
import { DownloadRestoredPhoto } from "./download-restored-photo";
import { RestorationOptionsPicker } from "./restoration-options-picker";
import { type JobState, useRestorationJob } from "./use-restoration-job";

const PROGRESS: Record<JobState["phase"], string> = {
  idle: "",
  starting: "Starting the restoration…",
  running: "Restoring your photo… This usually takes under a minute.",
  succeeded: "Your restored photo is ready.",
  failed: "",
};
const RERUN_PROGRESS = "Restoring with your new options…";

/**
 * Restore an uploaded photo: choose options, start the job, follow its
 * progress, retry on failure (FR-2, FR-3), and compare the result with the
 * original (FR-4). After a result, the options stay right here so a rerun
 * with different options starts from the comparison; the last result stays
 * on screen until the new one is ready, and after a failed rerun.
 */
export function RestorePanel({
  photoId,
  originalImageUrl,
}: {
  photoId: string;
  originalImageUrl: string;
}) {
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

  // The latest successful result. It survives a rerun and a failed rerun, so
  // there's always something to compare against (and to download) once one
  // restore worked.
  const [shownResult, setShownResult] = useState<{
    id: string;
    imageUrl: string;
  } | null>(null);
  const latest =
    state.phase === "succeeded" && state.restoration.resultImageUrl
      ? { id: state.restoration.id, imageUrl: state.restoration.resultImageUrl }
      : null;
  if (latest && latest.id !== shownResult?.id) setShownResult(latest);

  function restore(chosen: RestorationOptions) {
    setLastOptions(chosen);
    void start(chosen);
  }

  return (
    <section aria-labelledby={headingId} className="flex w-full flex-col gap-4">
      <h2 id={headingId} className="text-lg font-semibold">
        Restore this photo
      </h2>

      {shownResult ? (
        <>
          <CompareImages
            originalSrc={originalImageUrl}
            restoredSrc={shownResult.imageUrl}
          />
          <DownloadRestoredPhoto restorationId={shownResult.id} />
        </>
      ) : (
        // A plain img, not next/image: the optimizer would fetch the image
        // server-side without the owner's cookie and get a 404.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={originalImageUrl}
          alt="Original photo"
          className="h-auto w-full rounded-lg"
        />
      )}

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
        {busy && shownResult ? RERUN_PROGRESS : PROGRESS[state.phase]}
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
    </section>
  );
}
