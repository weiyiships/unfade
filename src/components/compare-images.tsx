"use client";

import { type UIEvent, useEffect, useId, useRef, useState } from "react";

export const ZOOM_LEVELS = [1, 2, 4] as const;
export type CompareMode = "slider" | "side-by-side";

const BUTTON =
  "border-foreground/30 focus-visible:outline-foreground min-h-11 rounded-lg border px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-40";
const PRESSED = "bg-foreground text-background border-foreground";

/** A photo frame: scrolls (and takes keyboard focus) only when zoomed in. */
function frameProps(zoomed: boolean, label: string) {
  return {
    role: "region",
    "aria-label": label,
    tabIndex: zoomed ? 0 : undefined,
    className: `relative w-full rounded-lg focus-visible:outline-foreground focus-visible:outline-2 focus-visible:outline-offset-2 ${
      zoomed ? "max-h-[70vh] overflow-auto" : "overflow-hidden"
    }`,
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
 *   scrolls the page and pans a zoomed photo.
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
        <div role="group" aria-label="Comparison view" className="flex gap-2">
          {(
            [
              ["slider", "Slider"],
              ["side-by-side", "Side by side"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={mode === value}
              className={`${BUTTON} ${mode === value ? PRESSED : ""}`}
              onClick={() => setMode(value)}
            >
              {label}
            </button>
          ))}
        </div>

        <div role="group" aria-label="Zoom" className="flex items-center gap-2">
          <button
            type="button"
            className={BUTTON}
            disabled={zoomIndex === 0}
            onClick={() => setZoomIndex((i) => Math.max(0, i - 1))}
          >
            Zoom out
          </button>
          <span
            data-testid="zoom-level"
            aria-live="polite"
            className="min-w-8 text-center text-sm tabular-nums"
          >
            {zoom}×
          </span>
          <button
            type="button"
            className={BUTTON}
            disabled={zoomIndex === ZOOM_LEVELS.length - 1}
            onClick={() =>
              setZoomIndex((i) => Math.min(ZOOM_LEVELS.length - 1, i + 1))
            }
          >
            Zoom in
          </button>
        </div>
      </div>

      {mode === "slider" ? (
        <>
          <div {...frameProps(zoomed, "Before and after")} ref={sliderFrame}>
            <div
              data-testid="zoom-layer"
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
                className="bg-background pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 shadow-[0_0_0_1px_var(--foreground)]"
                style={{ left: `${position}%` }}
              />
            </div>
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
            className="accent-foreground focus-visible:outline-foreground min-h-11 w-full touch-pan-y rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2"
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
              <figcaption id={id} className="text-center text-sm font-medium">
                {caption}
              </figcaption>
            </figure>
          ))}
        </div>
      )}
    </div>
  );
}
