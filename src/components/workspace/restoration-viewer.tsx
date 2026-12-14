"use client";

import { type ReactNode, useCallback, useMemo, useState } from "react";
import { CompareImages } from "@/components/compare-images";
import { ExportDialog } from "@/components/export-dialog";
import { ImageMetadata } from "@/components/image-metadata";
import { RestorationHistory } from "@/components/restoration-history";
import { RestorationSummary } from "@/components/restoration-summary";
import {
  type HistoryWorkspace,
  useRestorationHistory,
} from "@/components/use-restoration-history";
import type { ImageSize, OutputSizeRules } from "@/lib/domain/image-dimensions";
import type { WorkspaceResult } from "@/lib/domain/workspace-state";
import type { RestorationOptions } from "@/lib/validation/restoration-options";
import { AdjustmentsSection, AdjustmentsSidebar } from "./adjustments-sidebar";
import type { CompareMode } from "./compare-mode-toggle";
import { useImageViewport } from "./use-image-viewport";
import { useNaturalSize } from "./use-natural-size";
import { useWorkspaceShortcuts } from "./use-workspace-shortcuts";
import { WorkspaceShell } from "./workspace-shell";
import { WorkspaceToolbar } from "./workspace-toolbar";

export type ViewedRestoration = {
  id: string;
  imageUrl: string;
  options: RestorationOptions | null;
  /** ISO 8601. */
  createdAt: string;
};

/**
 * A stored restoration in the workspace shell, read-only (#71): the same
 * toolbar and canvas as the photo page, and a "Details" panel instead of the
 * adjustments. The history (#75) can show the photo's other results, and
 * Export (#74) follows the shown one. Nothing here starts a restoration.
 *
 * - `toolbarStart`: e.g. the link back to My photos.
 * - `panelFooter`: actions kept in view (restore again, delete).
 */
export function RestorationViewer({
  title,
  photoId,
  originalSrc,
  restoration,
  original,
  sizeRules,
  fileName,
  toolbarStart,
  panelFooter,
}: {
  title: string;
  photoId: string;
  originalSrc: string;
  restoration: ViewedRestoration;
  /** The photo's stored pixel size. */
  original: ImageSize;
  sizeRules: OutputSizeRules;
  /** The original's file name, for the export's default name. */
  fileName?: string;
  toolbarStart?: ReactNode;
  panelFooter?: ReactNode;
}) {
  const viewport = useImageViewport();
  const [mode, setMode] = useState<CompareMode>("slider");
  const [shown, setShown] = useState<{
    result: WorkspaceResult | null;
    options: RestorationOptions | null;
  }>({
    result: { id: restoration.id, imageUrl: restoration.imageUrl },
    options: restoration.options,
  });
  const showResult = useCallback(
    (result: WorkspaceResult | null, options: RestorationOptions | null) =>
      setShown({ result, options }),
    [],
  );
  // A read-only workspace for the history: always settled, never running.
  const workspace: HistoryWorkspace = useMemo(
    () => ({
      status: "completed",
      result: shown.result,
      appliedOptions: shown.options,
      showResult,
    }),
    [shown, showResult],
  );
  const history = useRestorationHistory({
    photoId,
    workspace,
    initialRestorationId: restoration.id,
  });
  useWorkspaceShortcuts({ viewport, history });
  const result = shown.result;
  const output = useNaturalSize(result?.imageUrl ?? null);
  const createdAt =
    history.current?.id === result?.id && history.current
      ? history.current.createdAt
      : restoration.createdAt;

  return (
    <WorkspaceShell
      title={title}
      toolbar={
        <WorkspaceToolbar
          viewport={viewport}
          mode={mode}
          onModeChange={setMode}
          showModes={Boolean(result)}
          start={toolbarStart}
          end={
            <ExportDialog
              restorationId={result?.id ?? null}
              size={output}
              defaultName={fileName}
            />
          }
        />
      }
      panel={
        <AdjustmentsSidebar title="Details" footer={panelFooter}>
          <AdjustmentsSection title="Restoration">
            {result ? (
              <RestorationSummary
                options={shown.options}
                createdAt={new Date(createdAt)}
              />
            ) : (
              <p className="text-sm font-medium">Original photo</p>
            )}
          </AdjustmentsSection>
          <AdjustmentsSection title="Image size">
            <ImageMetadata
              original={original}
              options={null}
              sizeRules={sizeRules}
              output={result ? output : null}
            />
          </AdjustmentsSection>
          <RestorationHistory history={history} />
        </AdjustmentsSidebar>
      }
    >
      <CompareImages
        originalSrc={originalSrc}
        restoredSrc={result?.imageUrl}
        viewport={viewport}
        mode={mode}
        onModeChange={setMode}
        controls={viewport.isFullscreen}
      />
    </WorkspaceShell>
  );
}
