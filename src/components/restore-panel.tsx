"use client";

import { CircleAlertIcon, InfoIcon } from "lucide-react";
import { useState } from "react";
import type { ImageSize, OutputSizeRules } from "@/lib/domain/image-dimensions";
import { CompareImages, type CompareMode } from "./compare-images";
import { ExportDialog } from "./export-dialog";
import { ImageMetadata } from "./image-metadata";
import { ProcessingSteps } from "./processing-steps";
import { RestorationHistory } from "./restoration-history";
import { RestorationOptionsPicker } from "./restoration-options-picker";
import { Alert, AlertDescription } from "./ui/alert";
import { Button } from "./ui/button";
import { DecorativeSpinner } from "./ui/spinner";
import { useRestorationHistory } from "./use-restoration-history";
import { useRestoreWorkspace } from "./use-restore-workspace";
import {
  AdjustmentsSection,
  AdjustmentsSidebar,
} from "./workspace/adjustments-sidebar";
import { useImageViewport } from "./workspace/use-image-viewport";
import { useNaturalSize } from "./workspace/use-natural-size";
import { useWorkspaceShortcuts } from "./workspace/use-workspace-shortcuts";
import { WorkspaceShell } from "./workspace/workspace-shell";
import { WorkspaceStatusBadge } from "./workspace/workspace-status-badge";
import { WorkspaceToolbar } from "./workspace/workspace-toolbar";

export const STALE_PREVIEW_MESSAGE =
  "Preview doesn't reflect the selected adjustments";

/**
 * The restore workspace for an uploaded photo (#71): choose options, start
 * the job, follow its progress, retry on failure (FR-2, FR-3), and compare
 * the result with the original (FR-4) on the canvas.
 *
 * - Toolbar: comparison view, zoom, fullscreen, a short state label, and
 *   Export (#74) for the shown result, off while a run is in flight.
 * - Canvas: the original alone, then the comparison. The last result stays
 *   on screen during a rerun and after a failed one.
 * - Adjustments panel: the options, the image size, and the history (#75)
 *   in its body; the stale notice, the error and its next step, the
 *   processing steps (#73), the primary action, and the live status line in
 *   its footer, so they are always in view.
 *
 * The state and labels come from `useRestoreWorkspace` (#69).
 */
export function RestorePanel({
  photoId,
  originalImageUrl,
  original,
  sizeRules,
  fileName,
  initialRestorationId,
}: {
  photoId: string;
  originalImageUrl: string;
  /** The original's file name, for the export's default name. */
  fileName?: string;
  /** Show this result first once the history loads. */
  initialRestorationId?: string;
  /** The photo's stored pixel size. */
  original: ImageSize;
  /** From `configuredOutputSizeRules` on the server. */
  sizeRules: OutputSizeRules;
}) {
  const workspace = useRestoreWorkspace(photoId);
  const history = useRestorationHistory({
    photoId,
    workspace,
    initialRestorationId,
  });
  const viewport = useImageViewport();
  useWorkspaceShortcuts({ viewport, history });
  const [mode, setMode] = useState<CompareMode>("slider");
  const { result, primaryAction } = workspace;
  const busy = workspace.status === "processing";
  const measured = useNaturalSize(result?.imageUrl ?? null);
  // The measured size only describes the selected options when the result
  // was made with them.
  const output = result && !busy && !workspace.isStale ? measured : null;

  const toolbar = (
    <WorkspaceToolbar
      viewport={viewport}
      mode={mode}
      onModeChange={setMode}
      showModes={Boolean(result)}
      status={<WorkspaceStatusBadge status={workspace.status} />}
      end={
        <ExportDialog
          // Not while a run is in flight (#73): the shown result is about to change.
          restorationId={workspace.exportDisabled ? null : (result?.id ?? null)}
          size={measured}
          defaultName={fileName}
        />
      }
    />
  );

  const panel = (
    // The options picker's own legend says "Adjustments" (#72).
    <AdjustmentsSidebar
      hideTitle
      footer={
        <>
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
                {workspace.errorNextStep && <p>{workspace.errorNextStep}</p>}
              </AlertDescription>
            </Alert>
          )}
          {/* The status line below already announces progress. */}
          <ProcessingSteps
            steps={workspace.steps}
            stage={workspace.stage}
            announce={false}
          />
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
            className="text-muted-foreground text-sm empty:hidden"
          >
            {workspace.statusMessage}
          </p>
        </>
      }
    >
      <RestorationOptionsPicker
        value={workspace.pendingOptions}
        disabled={workspace.optionsDisabled}
        error={workspace.validationError}
        onChange={(next) => workspace.setOptions(next)}
        original={original}
        sizeRules={sizeRules}
      />
      <AdjustmentsSection title="Image size">
        <ImageMetadata
          original={original}
          options={workspace.pendingOptions}
          sizeRules={sizeRules}
          output={output}
        />
      </AdjustmentsSection>
      <RestorationHistory history={history} />
    </AdjustmentsSidebar>
  );

  return (
    <WorkspaceShell title="Restore your photo" toolbar={toolbar} panel={panel}>
      <div className="relative flex min-h-0 flex-1 flex-col">
        <CompareImages
          originalSrc={originalImageUrl}
          restoredSrc={result?.imageUrl}
          viewport={viewport}
          mode={mode}
          onModeChange={setMode}
          // In fullscreen the toolbar is out of view: the canvas brings its own.
          controls={viewport.isFullscreen}
        />
        {busy && !result && (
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
    </WorkspaceShell>
  );
}
