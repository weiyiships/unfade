"use client";

import { type UIEvent, useEffect, useId, useRef, useState } from "react";

export const ZOOM_LEVELS = [1, 2, 4] as const;
export type CompareMode = "slider" | "side-by-side";

const BUTTON_BASE =
  "focus-visible:outline-accent min-h-11 rounded-full border px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-40";
const BUTTON = `${BUTTON_BASE} border-border bg-surface hover:bg-surface-muted`;
const PRESSED = `${BUTTON_BASE} border-accent bg-accent text-accent-foreground hover:bg-accent-hover`;
/** "Before" and "Restored" under the slider photo, on its two sides. */
const TAG_BASE = "text-xs font-semibold tracking-wider uppercase";
const TAG = `${TAG_BASE} text-muted`;
const TAG_RESTORED = `${TAG_BASE} text-accent`;

/** A photo frame: scrolls (and takes keyboard focus) only when zoomed in. */
function frameProps(zoomed: boolean, label: string) {
  return {
    role: "region",
    "aria-label": label,
    tabIndex: zoomed ? 0 : undefined,
    className: `relative w-full rounded-xl focus-visible:outline-accent focus-visible:outline-2 focus-visible:outline-offset-2 ${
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
              className={mode === value ? PRESSED : BUTTON}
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
                className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.35)]"
                style={{ left: `${position}%` }}
              >
                <span className="absolute top-1/2 left-1/2 flex size-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-black/20 bg-white text-stone-700 shadow-lg">
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="size-4"
                  >
                    <path d="M9 6l-6 6 6 6M15 6l6 6-6 6" />
                  </svg>
                </span>
              </div>
            </div>
          </div>
          {/* Visual only: the range input below names both sides for screen readers. */}
          <div aria-hidden="true" className="flex justify-between px-1">
            <span className={TAG}>Before</span>
            <span className={TAG_RESTORED}>Restored</span>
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
            className="accent-accent focus-visible:outline-accent min-h-11 w-full touch-pan-y rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2"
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
              <figcaption
                id={id}
                className={`text-center ${caption === "After" ? TAG_RESTORED : TAG}`}
              >
                {caption}
              </figcaption>
            </figure>
          ))}
        </div>
      )}
    </div>
  );
}
