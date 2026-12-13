"use client";

import type { ReactNode } from "react";
import { type CompareMode, CompareModeToggle } from "./compare-mode-toggle";
import { KeyboardShortcutsButton } from "./keyboard-shortcuts-button";
import type { ImageViewport } from "./use-image-viewport";
import { WorkspacePanelTrigger } from "./workspace-panel";
import { ZoomControls } from "./zoom-controls";

/**
 * The workspace's compact toolbar (#71): the comparison view, zoom, and
 * fullscreen for the canvas, and the keyboard shortcut list (#76), with
 * slots around them.
 *
 * - `start`: before the canvas controls (e.g. a back link).
 * - `status`: a short, visual state label; the live status line is in the panel.
 * - `end`: actions at the far end (download links now, the export dialog later).
 *
 * It wraps onto more rows on narrow screens. Below `lg` it also has the
 * button that opens the panel in a sheet (#77, `WorkspacePanelTrigger`).
 */
export function WorkspaceToolbar({
  label = "Image tools",
  viewport,
  mode,
  onModeChange,
  showModes,
  start,
  status,
  end,
}: {
  label?: string;
  viewport: ImageViewport;
  mode: CompareMode;
  onModeChange: (mode: CompareMode) => void;
  /** Show the comparison view toggle: only once there is a result. */
  showModes: boolean;
  start?: ReactNode;
  status?: ReactNode;
  end?: ReactNode;
}) {
  return (
    <div
      role="toolbar"
      aria-label={label}
      aria-orientation="horizontal"
      className="flex flex-wrap items-center gap-2 border-b px-2 py-2 lg:px-4"
    >
      {start}
      <WorkspacePanelTrigger />
      {showModes && (
        <CompareModeToggle mode={mode} onModeChange={onModeChange} />
      )}
      <ZoomControls viewport={viewport} />
      <KeyboardShortcutsButton />
      {(status || end) && (
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {status}
          {end}
        </div>
      )}
    </div>
  );
}
