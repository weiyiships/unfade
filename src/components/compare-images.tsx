"use client";

import { ChevronsLeftRightIcon, ZoomInIcon, ZoomOutIcon } from "lucide-react";
import { type UIEvent, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Toggle } from "@/components/ui/toggle";
import { cn } from "@/lib/utils";

export const ZOOM_LEVELS = [1, 2, 4] as const;
export type CompareMode = "slider" | "side-by-side";

/** "Before" and "After" labels under the photos. */
const CAPTION = "text-muted-foreground text-xs font-medium";

/** A photo frame: scrolls (and takes keyboard focus) only when zoomed in. */
function frameProps(zoomed: boolean, label: string) {
  return {
    role: "region",
    "aria-label": label,
    tabIndex: zoomed ? 0 : undefined,
    className: cn(
      "bg-muted relative w-full rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
      zoomed ? "max-h-[70vh] overflow-auto" : "overflow-hidden",
    ),
  } as const;
}

/**
 * Before and after comparison of an original and a restored photo (#13,
 * FR-4).
 *
 * - Slider view: the restored photo sits on top of the original, clipped at
 *   the divider, so the original shows to its left and the restored photo to
 *   its right. The divider is a native range input, so mouse, touch, and
 *   keyboard (arrows, Home, End, Page Up/Down) work with no extra code. It sits
 *   under the photo rather than over it, so dragging on the photo still
 *   scrolls the page and pans a zoomed photo. The handle on the divider can
 *   also be dragged with a mouse or finger (#59); only the handle takes over
 *   touch drags.
 * - Side-by-side view: "Before" and "After" columns that scroll together.
 * - Zoom (1×, 2×, 4×) enlarges both photos; pan by scrolling. Switching views
 *   keeps the zoom and the divider position.
 */
export function CompareImages({
  originalSrc,
  restoredSrc,
}: {
  originalSrc: string;
  restoredSrc: string;
}) {
  const [mode, setMode] = useState<CompareMode>("slider");
  const [position, setPosition] = useState(50);
  const [zoomIndex, setZoomIndex] = useState(0);
  const zoom = ZOOM_LEVELS[zoomIndex];
  const zoomed = zoom > 1;
  const beforeId = useId();
  const afterId = useId();
  const columns = useRef<Array<HTMLDivElement | null>>([null, null]);
  const sliderFrame = useRef<HTMLDivElement | null>(null);
  // Read inside the zoom effect without re-running it on every slider move,
  // which would make the photo jump while dragging.
  const positionRef = useRef(position);
  positionRef.current = position;
  const sliderLayer = useRef<HTMLDivElement | null>(null);
  const dragging = useRef(false);

  /** Moves the divider to a pointer's x, measured across the whole (zoomed) photo. */
  function dragTo(clientX: number) {
    const layer = sliderLayer.current;
    if (!layer) return;
    const { left, width } = layer.getBoundingClientRect();
    if (width <= 0) return;
    const percent = Math.round(((clientX - left) / width) * 100);
    setPosition(Math.min(100, Math.max(0, percent)));
  }

  // When zoom changes in slider view, scroll so the divider is centered;
  // otherwise a zoomed frame starts at the left edge with the divider (and the
  // restored side) out of view.
  useEffect(() => {
    const frame = sliderFrame.current;
    if (mode !== "slider" || !frame) return;
    const dividerX = (frame.scrollWidth * positionRef.current) / 100;
    frame.scrollLeft = Math.max(0, dividerX - frame.clientWidth / 2);
  }, [zoom, mode]);

  // Keep the two side-by-side frames showing the same part of the photo.
  function syncScroll(from: number) {
    return (event: UIEvent<HTMLDivElement>) => {
      const source = event.currentTarget;
      const other = columns.current[1 - from];
      if (!other) return;
      if (other.scrollLeft !== source.scrollLeft) {
        other.scrollLeft = source.scrollLeft;
      }
      if (other.scrollTop !== source.scrollTop) {
        other.scrollTop = source.scrollTop;
      }
    };
  }

  const layerStyle = { width: `${zoom * 100}%` };

  return (
    <div className="flex w-full flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label="Comparison view" className="flex gap-1">
          {(
            [
              ["slider", "Slider"],
              ["side-by-side", "Side by side"],
            ] as const
          ).map(([value, label]) => (
            <Toggle
              key={value}
              variant="outline"
              pressed={mode === value}
              // Works like a radio: pressing the active view keeps it on.
              onPressedChange={() => setMode(value)}
            >
              {label}
            </Toggle>
          ))}
        </div>

        <div role="group" aria-label="Zoom" className="flex items-center gap-1">
          <Button
            variant="outline"
            size="icon"
            aria-label="Zoom out"
            disabled={zoomIndex === 0}
            onClick={() => setZoomIndex((i) => Math.max(0, i - 1))}
          >
            <ZoomOutIcon aria-hidden="true" />
          </Button>
          <span
            data-testid="zoom-level"
            aria-live="polite"
            className="text-muted-foreground min-w-8 text-center text-sm tabular-nums"
          >
            {zoom}×
          </span>
          <Button
            variant="outline"
            size="icon"
            aria-label="Zoom in"
            disabled={zoomIndex === ZOOM_LEVELS.length - 1}
            onClick={() =>
              setZoomIndex((i) => Math.min(ZOOM_LEVELS.length - 1, i + 1))
            }
          >
            <ZoomInIcon aria-hidden="true" />
          </Button>
        </div>
      </div>

      {mode === "slider" ? (
        <>
          <div {...frameProps(zoomed, "Before and after")} ref={sliderFrame}>
            <div
              data-testid="zoom-layer"
              ref={sliderLayer}
              className="relative"
              style={layerStyle}
            >
              {/* Plain img: next/image would fetch it without the owner's cookie. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={originalSrc}
                alt="Original photo"
                draggable={false}
                className="block h-auto w-full select-none"
              />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={restoredSrc}
                alt="Restored photo"
                draggable={false}
                className="absolute inset-0 h-full w-full select-none"
                style={{ clipPath: `inset(0 0 0 ${position}%)` }}
              />
              <div
                data-testid="compare-divider"
                aria-hidden="true"
                className="bg-background ring-foreground/20 pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 ring-1"
                style={{ left: `${position}%` }}
              >
                {/* Pointer-only drag target (#59); the range input below stays
                    the accessible control. touch-none on the handle alone, so
                    swipes elsewhere on the photo still scroll and pan. */}
                <span
                  className="pointer-events-auto absolute top-1/2 left-1/2 flex size-11 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize touch-none items-center justify-center"
                  onPointerDown={(event) => {
                    event.currentTarget.setPointerCapture(event.pointerId);
                    dragging.current = true;
                    dragTo(event.clientX);
                  }}
                  onPointerMove={(event) => {
                    if (dragging.current) dragTo(event.clientX);
                  }}
                  onPointerUp={() => {
                    dragging.current = false;
                  }}
                  onPointerCancel={() => {
                    dragging.current = false;
                  }}
                >
                  <span className="bg-background text-foreground flex size-7 items-center justify-center rounded-md border shadow-sm">
                    <ChevronsLeftRightIcon className="size-4" />
                  </span>
                </span>
              </div>
            </div>
          </div>
          {/* Visual only: the range input below names both sides for screen readers. */}
          <div aria-hidden="true" className="flex justify-between">
            <span className={CAPTION}>Before</span>
            <span className={CAPTION}>After</span>
          </div>

          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={position}
            aria-label="Compare before and after"
            aria-valuetext={`${position}% original, ${100 - position}% restored`}
            onChange={(event) => setPosition(Number(event.target.value))}
            className="accent-primary focus-visible:ring-ring/50 min-h-11 w-full touch-pan-y rounded-md outline-none focus-visible:ring-3"
          />
        </>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              [beforeId, "Before", originalSrc, "Original photo"],
              [afterId, "After", restoredSrc, "Restored photo"],
            ] as const
          ).map(([id, caption, src, alt], index) => (
            <figure
              key={caption}
              aria-labelledby={id}
              className="flex min-w-0 flex-col gap-1"
            >
              <div
                {...frameProps(zoomed, `${caption} photo`)}
                ref={(node) => {
                  columns.current[index] = node;
                }}
                onScroll={syncScroll(index)}
              >
                <div data-testid="zoom-layer" style={layerStyle}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={src}
                    alt={alt}
                    draggable={false}
                    className="block h-auto w-full select-none"
                  />
                </div>
              </div>
              <figcaption id={id} className={cn("text-center", CAPTION)}>
                {caption}
              </figcaption>
            </figure>
          ))}
        </div>
      )}
    </div>
  );
}
