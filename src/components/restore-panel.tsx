"use client";

import { CircleAlertIcon, InfoIcon } from "lucide-react";
import { useId } from "react";
import { cn } from "@/lib/utils";
import { CompareImages } from "./compare-images";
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
import { useRestoreWorkspace } from "./use-restore-workspace";

export const STALE_PREVIEW_MESSAGE =
  "Preview doesn't reflect the selected adjustments";

/**
 * Restore an uploaded photo: choose options, start the job, follow its
 * progress, retry on failure (FR-2, FR-3), and compare the result with the
 * original (FR-4). After a result, the options stay right here so a rerun
 * with different options starts from the comparison; the last result stays
 * on screen until the new one is ready, and after a failed rerun. The state
 * and labels come from `useRestoreWorkspace` (#69).
 */
export function RestorePanel({
  photoId,
  originalImageUrl,
}: {
  photoId: string;
  originalImageUrl: string;
}) {
  const headingId = useId();
  const workspace = useRestoreWorkspace(photoId);
  const { result: shownResult, primaryAction } = workspace;
  const busy = workspace.status === "processing";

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
                className="h-[min(70svh,40rem)]"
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
            <DownloadRestoredPhoto restorationId={shownResult.id} />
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
            value={workspace.pendingOptions}
            disabled={workspace.optionsDisabled}
            error={workspace.validationError}
            onChange={(next) => workspace.setOptions(next)}
          />

          {workspace.isStale && (
            <p className="text-muted-foreground flex items-start gap-2 text-sm">
              <InfoIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              {STALE_PREVIEW_MESSAGE}
            </p>
          )}

          {workspace.error && (
            <Alert variant="destructive">
              <CircleAlertIcon aria-hidden="true" />
              <AlertDescription>
                <p>{workspace.error}</p>
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
        <CardFooter className="flex-col items-stretch gap-3">
          <Button
            className="w-full"
            disabled={primaryAction.disabled}
            onClick={primaryAction.onClick}
          >
            {busy && <DecorativeSpinner />}
            {primaryAction.label}
          </Button>
          <p
            role="status"
            aria-live="polite"
            className="text-muted-foreground text-sm"
          >
            {workspace.statusMessage}
          </p>
        </CardFooter>
      </Card>
    </section>
  );
}
