"use client";

import { CircleAlertIcon } from "lucide-react";
import { useId, useState } from "react";
import { cn } from "@/lib/utils";
import {
  type RestorationOptions,
  type RestorationOptionsInput,
  restorationOptionsSchema,
} from "@/lib/validation/restoration-options";
import { CompareImages } from "./compare-images";
import { BrowserUpscaleButton } from "./browser-upscale-button";
import { DownloadRestoredPhoto } from "./download-restored-photo";
import { RestorationOptionsPicker } from "./restoration-options-picker";
import { Alert, AlertDescription } from "./ui/alert";
import { Button } from "./ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "./ui/card";
import { DecorativeSpinner } from "./ui/spinner";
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
    <section
      aria-labelledby={headingId}
      className="grid w-full items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]"
    >
      <Card>
        <CardContent className="flex flex-col gap-4">
          {/* While restoring, keep room for the overlay even before the photo loads. */}
          <div className={cn("relative", busy && !shownResult && "min-h-48")}>
            {shownResult ? (
              <CompareImages
                originalSrc={originalImageUrl}
                restoredSrc={shownResult.imageUrl}
              />
            ) : (
              // A plain img, not next/image: the optimizer would fetch the image
              // server-side without the owner's cookie and get a 404.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={originalImageUrl}
                alt="Original photo"
                className="bg-muted h-auto w-full rounded-lg"
              />
            )}
            {busy && !shownResult && (
              // Visual only: the status line announces the progress.
              <div
                aria-hidden="true"
                className="bg-background/80 absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-lg text-sm font-medium backdrop-blur-sm"
              >
                <DecorativeSpinner className="size-5" />
                Restoring…
              </div>
            )}
          </div>
          {shownResult && (
            <>
              <DownloadRestoredPhoto restorationId={shownResult.id} />
              <BrowserUpscaleButton
                key={shownResult.imageUrl}
                src={shownResult.imageUrl}
              />
            </>
          )}
        </CardContent>
      </Card>

      <Card className="lg:sticky lg:top-20">
        <CardHeader>
          <CardTitle>
            <h2 id={headingId}>Restore this photo</h2>
          </CardTitle>
          <CardDescription>
            Options run in a fixed order: repair, faces, color, then upscale.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <RestorationOptionsPicker
            value={options}
            disabled={busy}
            onChange={(next, nextParsed) => {
              setOptions(next);
              setParsed(nextParsed);
            }}
          />

          {state.phase === "failed" && (
            <Alert variant="destructive">
              <CircleAlertIcon aria-hidden="true" />
              <AlertDescription className="flex flex-col items-start gap-3">
                <p>{state.message}</p>
                {lastOptions && (
                  <Button
                    variant="outline"
                    className="text-foreground"
                    onClick={() => restore(lastOptions)}
                  >
                    Try again
                  </Button>
                )}
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
        <CardFooter className="flex-col items-stretch gap-3">
          <Button
            className="w-full"
            disabled={busy || parsed === null}
            onClick={() => parsed && restore(parsed)}
          >
            {busy && <DecorativeSpinner />}
            Restore
          </Button>
          <p
            role="status"
            aria-live="polite"
            className="text-muted-foreground text-sm"
          >
            {busy && shownResult ? RERUN_PROGRESS : PROGRESS[state.phase]}
          </p>
        </CardFooter>
      </Card>
    </section>
  );
}
