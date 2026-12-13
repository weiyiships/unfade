"use client";

import {
  ChevronDownIcon,
  MaximizeIcon,
  MinimizeIcon,
  ScanIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ZOOM_PRESETS, zoomPercent } from "@/lib/domain/viewport";
import { cn } from "@/lib/utils";
import type { ImageViewport } from "./use-image-viewport";

/**
 * Zoom out, the zoom readout with its presets (Fit to view, 100%, 200%,
 * 400%), zoom in, and fullscreen (#68). This is canvas magnification, so it
 * says "Zoom", never "upscale".
 */
export function ZoomControls({
  viewport,
  className,
}: {
  viewport: ImageViewport;
  className?: string;
}) {
  const { ready, isFullscreen } = viewport;
  return (
    <div
      role="group"
      aria-label="Zoom"
      className={cn("flex items-center gap-1", className)}
    >
      <Button
        variant="outline"
        size="icon"
        aria-label="Zoom out"
        disabled={!viewport.canZoomOut}
        onClick={viewport.zoomOut}
      >
        <ZoomOutIcon aria-hidden="true" />
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild disabled={!ready}>
          <Button
            variant="outline"
            aria-label={`Zoom ${viewport.zoomLabel}, presets`}
            className="min-w-20 tabular-nums"
          >
            <span data-testid="zoom-level">{viewport.zoomLabel}</span>
            <ChevronDownIcon aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="center" className="w-auto">
          <DropdownMenuItem onSelect={viewport.fit}>
            <ScanIcon aria-hidden="true" />
            Fit to view
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {ZOOM_PRESETS.map((scale) => (
            <DropdownMenuItem
              key={scale}
              onSelect={() => viewport.zoomTo(scale)}
            >
              {scale === 1 ? "Actual size (100%)" : zoomPercent(scale)}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Button
        variant="outline"
        size="icon"
        aria-label="Zoom in"
        disabled={!viewport.canZoomIn}
        onClick={viewport.zoomIn}
      >
        <ZoomInIcon aria-hidden="true" />
      </Button>
      <Button
        variant="outline"
        size="icon"
        aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
        onClick={viewport.toggleFullscreen}
      >
        {isFullscreen ? (
          <MinimizeIcon aria-hidden="true" />
        ) : (
          <MaximizeIcon aria-hidden="true" />
        )}
      </Button>
    </div>
  );
}
