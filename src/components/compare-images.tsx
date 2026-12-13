"use client";

import { ChevronsLeftRightIcon, ZoomInIcon, ZoomOutIcon } from "lucide-react";
import {
  type SyntheticEvent,
  type UIEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Button } from "@/components/ui/button";
import { Toggle } from "@/components/ui/toggle";
import { cn } from "@/lib/utils";

export const ZOOM_LEVELS = [1, 2, 4] as const;
export type CompareMode = "slider" | "side-by-side";

/** How far a finger moves before it counts as a drag rather than a tap. */
const SLIDE_START_PX = 8;

/** "Before" and "After" labels under the photos. */
const CAPTION = "text-muted-foreground text-xs font-medium";

/** Pixel size of a loaded photo, as the browser decoded it. */
export type ImageSize = { width: number; height: number };
type Side = "original" | "restored";

const SIZE_LABEL: Record<Side, string> = {
  original: "Original size: ",
  restored: "Restored size: ",
};

/**
 * "640 × 480 px", plus "(2× larger)" on the restored side when its width
 * differs from the original's, so the visitor can see whether upscaling ran.
 */
export function formatSize(size: ImageSize, original?: ImageSize): string {
  const text = `${size.width} × ${size.height} px`;
  if (!original || original.width === 0 || size.width === original.width) {
    return text;
  }
  // Two significant digits: 2×, 1.5×, 0.33×, and never 0× for a big shrink.
  const scale = Number((size.width / original.width).toPrecision(2));
  if (scale === 1) return text;
  return `${text} (${scale}× ${scale > 1 ? "larger" : "smaller"})`;
}

/** The photo's pixel size under its caption. Read aloud, unlike the caption row. */
function SizeText({
  side,
  sizes,
}: {
  side: Side;
  sizes: Partial<Record<Side, ImageSize>>;
}) {
  const size = sizes[side];
  if (!size) return null;
  return (
    <span
      data-testid={`${side}-size`}
      className="text-muted-foreground text-xs tabular-nums"
    >
      <span className="sr-only">{SIZE_LABEL[side]}</span>
      {formatSize(size, side === "restored" ? sizes.original : undefined)}
    </span>
  );
}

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
 *   its right. The divider is moved on the photo itself (#59): a click places
 *   it and it follows the mouse while the button is held; a finger drags it
 *   sideways or places it with a tap. Hovering alone moves nothing. Vertical
 *   swipes still scroll the page (touch-action: pan-y). A zoomed photo pans with a
 *   trackpad, scroll wheel, scrollbars, or the arrow keys, since a sideways
 *   drag moves the divider. For the keyboard and screen readers the divider is
 *   also an invisible native range input (arrows, Home, End, Page Up/Down),
 *   whose focus ring shows on the handle.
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
  const [sizes, setSizes] = useState<Partial<Record<Side, ImageSize>>>({});

  const recordSize = useCallback((side: Side, img: HTMLImageElement) => {
    const { naturalWidth: width, naturalHeight: height } = img;
    if (!width || !height) return;
    setSizes((prev) =>
      prev[side]?.width === width && prev[side]?.height === height
        ? prev
        : { ...prev, [side]: { width, height } },
    );
  }, []);

  /**
   * Props that report an img's natural size: on load, and at mount for a
   * cached photo that finished loading before React attached its handler.
   */
  function sizeProps(side: Side) {
    return {
      onLoad: (event: SyntheticEvent<HTMLImageElement>) =>
        recordSize(side, event.currentTarget),
      ref: (node: HTMLImageElement | null) => {
        if (node?.complete) recordSize(side, node);
      },
    };
  }

  const sliderLayer = useRef<HTMLDivElement | null>(null);
  /** The mouse button or finger pressed on the photo, if any, and where it started. */
  const press = useRef<{
    id: number;
    x: number;
    y: number;
    sliding: boolean;
  } | null>(null);
  const frame = frameProps(zoomed, "Before and after");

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
          <div
            {...frame}
            ref={sliderFrame}
            className={cn(frame.className, "cursor-ew-resize touch-pan-y")}
            onPointerMove={(event) => {
              // Only while pressed: a held mouse button drags at once; a
              // finger once its drag is clearly sideways. Up and down is a
              // page scroll (touch-pan-y), and the browser sends a few small
              // moves before it takes over.
              const t = press.current;
              if (!t || t.id !== event.pointerId) return;
              const dx = Math.abs(event.clientX - t.x);
              const dy = Math.abs(event.clientY - t.y);
              if (!t.sliding && dx > SLIDE_START_PX && dx > dy) {
                t.sliding = true;
              }
              if (t.sliding) dragTo(event.clientX);
            }}
            onPointerDown={(event) => {
              // A mouse press places the divider right away; a finger waits,
              // since it may be starting a scroll.
              const mouse = event.pointerType !== "touch";
              if (mouse && event.button !== 0) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              press.current = {
                id: event.pointerId,
                x: event.clientX,
                y: event.clientY,
                sliding: mouse,
              };
              if (mouse) dragTo(event.clientX);
            }}
            onPointerUp={(event) => {
              const t = press.current;
              if (!t || t.id !== event.pointerId) return;
              press.current = null;
              const tap =
                Math.abs(event.clientX - t.x) <= SLIDE_START_PX &&
                Math.abs(event.clientY - t.y) <= SLIDE_START_PX;
              // A tap places the divider; a swipe up or down leaves it.
              if (t.sliding || tap) dragTo(event.clientX);
            }}
            onPointerCancel={() => {
              press.current = null;
            }}
          >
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
                {...sizeProps("original")}
                draggable={false}
                className="block h-auto w-full select-none"
              />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={restoredSrc}
                alt="Restored photo"
                {...sizeProps("restored")}
                draggable={false}
                className="absolute inset-0 h-full w-full select-none"
                style={{ clipPath: `inset(0 0 0 ${position}%)` }}
              />
              {/* The keyboard and screen reader control: invisible, on the
                  divider, so its focus ring shows on the handle (peer). The
                  frame handles the pointer, so this ignores it. */}
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={position}
                aria-label="Compare before and after"
                aria-valuetext={`${position}% original, ${100 - position}% restored`}
                onChange={(event) => setPosition(Number(event.target.value))}
                className="peer pointer-events-none absolute top-1/2 size-px opacity-0"
                style={{ left: `${position}%` }}
              />
              <div
                data-testid="compare-divider"
                aria-hidden="true"
                className="bg-background ring-foreground/20 pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 ring-1"
                style={{ left: `${position}%` }}
              />
              <span
                aria-hidden="true"
                className="bg-background text-foreground peer-focus-visible:ring-ring/50 pointer-events-none absolute top-1/2 flex size-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-md border shadow-sm peer-focus-visible:ring-3"
                style={{ left: `${position}%` }}
              >
                <ChevronsLeftRightIcon className="size-4" />
              </span>
            </div>
          </div>
          {/* The words are visual only: the range input names both sides
              for screen readers. The sizes are read aloud. */}
          <div className="flex justify-between gap-2">
            <div className="flex flex-col items-start">
              <span aria-hidden="true" className={CAPTION}>
                Before
              </span>
              <SizeText side="original" sizes={sizes} />
            </div>
            <div className="flex flex-col items-end text-right">
              <span aria-hidden="true" className={CAPTION}>
                After
              </span>
              <SizeText side="restored" sizes={sizes} />
            </div>
          </div>
        </>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              [beforeId, "Before", originalSrc, "Original photo", "original"],
              [afterId, "After", restoredSrc, "Restored photo", "restored"],
            ] as const
          ).map(([id, caption, src, alt, side], index) => (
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
                    {...sizeProps(side)}
                    draggable={false}
                    className="block h-auto w-full select-none"
                  />
                </div>
              </div>
              <figcaption className="flex flex-col items-center text-center">
                {/* Only the caption names the figure; the size is extra detail. */}
                <span id={id} className={CAPTION}>
                  {caption}
                </span>
                <SizeText side={side} sizes={sizes} />
              </figcaption>
            </figure>
          ))}
        </div>
      )}
    </div>
  );
}
