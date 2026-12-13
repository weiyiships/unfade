"use client";

import { type ReactNode, useState } from "react";
import { CompareImages } from "@/components/compare-images";
import { DownloadRestoredPhoto } from "@/components/download-restored-photo";
import { ImageMetadata } from "@/components/image-metadata";
import type { ImageSize, OutputSizeRules } from "@/lib/domain/image-dimensions";
import { AdjustmentsSection, AdjustmentsSidebar } from "./adjustments-sidebar";
import type { CompareMode } from "./compare-mode-toggle";
import { useImageViewport } from "./use-image-viewport";
import { useNaturalSize } from "./use-natural-size";
import { WorkspaceShell } from "./workspace-shell";
import { WorkspaceToolbar } from "./workspace-toolbar";

/**
 * A stored restoration in the workspace shell, read-only (#71): the same
 * toolbar and canvas as the photo page, and a "Details" panel instead of the
 * adjustments. Nothing here starts a restoration.
 *
 * - `toolbarStart`: e.g. the link back to My photos.
 * - `children`: the panel's first sections (the options and date).
 * - `panelFooter`: actions kept in view (restore again, delete).
 */
export function RestorationViewer({
  title,
  originalSrc,
  restoredSrc,
  restorationId,
  original,
  sizeRules,
  toolbarStart,
  panelFooter,
  children,
}: {
  title: string;
  originalSrc: string;
  restoredSrc: string;
  restorationId: string;
  /** The photo's stored pixel size. */
  original: ImageSize;
  sizeRules: OutputSizeRules;
  toolbarStart?: ReactNode;
  panelFooter?: ReactNode;
  children?: ReactNode;
}) {
  const viewport = useImageViewport();
  const [mode, setMode] = useState<CompareMode>("slider");
  const output = useNaturalSize(restoredSrc);

  return (
    <WorkspaceShell
      title={title}
      toolbar={
        <WorkspaceToolbar
          label="Image tools"
          viewport={viewport}
          mode={mode}
          onModeChange={setMode}
          showModes
          start={toolbarStart}
          end={<DownloadRestoredPhoto restorationId={restorationId} />}
        />
      }
      panel={
        <AdjustmentsSidebar title="Details" footer={panelFooter}>
          {children}
          <AdjustmentsSection title="Image size">
            <ImageMetadata
              original={original}
              options={null}
              sizeRules={sizeRules}
              output={output}
            />
          </AdjustmentsSection>
        </AdjustmentsSidebar>
      }
    >
      <CompareImages
        originalSrc={originalSrc}
        restoredSrc={restoredSrc}
        viewport={viewport}
        mode={mode}
        onModeChange={setMode}
        controls={viewport.isFullscreen}
      />
    </WorkspaceShell>
  );
}
