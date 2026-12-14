"use client";

import { ChevronsLeftRightIcon } from "lucide-react";
import {
  type PointerEvent,
  type SyntheticEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Badge } from "@/components/ui/badge";
import {
  type CompareMode,
  CompareModeToggle,
} from "@/components/workspace/compare-mode-toggle";
import { CanvasImage, ImageCanvas } from "@/components/workspace/image-canvas";
import {
  type ImageViewport,
  useImageViewport,
} from "@/components/workspace/use-image-viewport";
import { ZoomControls } from "@/components/workspace/zoom-controls";
import { cn } from "@/lib/utils";

export type { CompareMode };

/** "Before" and "After" badges over the photos. */
const BADGE =
  "bg-background/85 text-foreground border-border pointer-events-none absolute top-2 shadow-sm backdrop-blur-sm";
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

const clampPercent = (value: number) =>
  Math.min(100, Math.max(0, Math.round(value)));

/**
 * Before and after comparison of an original and a restored photo (#13,
 * FR-4), on the image canvas (#68).
 *
 * - All views draw both photos with one shared viewport (zoom and pan) in
 *   the reference image's coordinates, so a 2× or 4× result lines up with
 *   the original. Switching views keeps the zoom and pan.
 * - Slider: the restored photo covers the original to the right of a
 *   full-height divider. Only the divider (a 44px wide strip) moves it;
 *   dragging anywhere else pans. For the keyboard and screen readers the
 *   divider is also an invisible native range input, whose focus ring shows
 *   on the handle.
 * - Side by side: two panes with the same transform. Original only and
 *   Restored only show one photo.
 * - Without `restoredSrc` it shows the original alone on the same canvas.
 *
 * It fills the height it is given. Pass `viewport` (from `useImageViewport`)
 * and `mode`/`onModeChange` to drive it from a toolbar, and `controls={false}`
 * to hide its own controls.
 */
export function CompareImages({
  originalSrc,
  restoredSrc,
  viewport: external,
  mode: controlledMode,
  onModeChange,
  controls = true,
  className,
}: {
  originalSrc: string;
  restoredSrc?: string | null;
  viewport?: ImageViewport;
  mode?: CompareMode;
  onModeChange?: (mode: CompareMode) => void;
  /** Show the view toggle and zoom controls above the canvas. */
  controls?: boolean;
  className?: string;
}) {
  const own = useImageViewport();
  const viewport = external ?? own;
  const { dispatch } = viewport;
  const [ownMode, setOwnMode] = useState<CompareMode>("slider");
  const hasRestored = Boolean(restoredSrc);
  const mode = hasRestored ? (controlledMode ?? ownMode) : "original";
  const [position, setPosition] = useState(50);
  const beforeId = useId();
  const afterId = useId();

  function changeMode(next: CompareMode) {
    setOwnMode(next);
    onModeChange?.(next);
  }

  // Natural sizes by src, so a new photo or result is measured afresh.
  const [sizesBySrc, setSizesBySrc] = useState<Record<string, ImageSize>>({});
  const sizes: Partial<Record<Side, ImageSize>> = {
    original: sizesBySrc[originalSrc],
    restored: restoredSrc ? sizesBySrc[restoredSrc] : undefined,
  };
  // The canvas works in the largest photo's pixels: the result when there
  // is one, so 100% shows the restored photo pixel for pixel.
  const reference = sizes.restored ?? sizes.original;
  const referenceWidth = reference?.width ?? 0;
  const referenceHeight = reference?.height ?? 0;

  const recordSize = useCallback((src: string, img: HTMLImageElement) => {
    const { naturalWidth: width, naturalHeight: height } = img;
    if (!width || !height) return;
    setSizesBySrc((prev) =>
      prev[src]?.width === width && prev[src]?.height === height
        ? prev
        : { ...prev, [src]: { width, height } },
    );
  }, []);

  /**
   * Props that report an img's natural size: on load, and at mount for a
   * cached photo that finished loading before React attached its handler.
   */
  function sizeProps(src: string) {
    return {
      onLoad: (event: SyntheticEvent<HTMLImageElement>) =>
        recordSize(src, event.currentTarget),
      ref: (node: HTMLImageElement | null) => {
        if (node?.complete) recordSize(src, node);
      },
    };
  }

  // A new upload or a new result fits to view; other re-renders keep the
  // user's zoom and pan.
  const photosKey = `${originalSrc}\n${restoredSrc ?? ""}`;
  const shownKey = useRef<string | null>(null);
  useEffect(() => {
    if (shownKey.current !== null && shownKey.current !== photosKey) {
      dispatch({ type: "reset" });
    }
    shownKey.current = photosKey;
    if (referenceWidth > 0 && referenceHeight > 0) {
      dispatch({
        type: "setContent",
        size: { width: referenceWidth, height: referenceHeight },
      });
    }
  }, [dispatch, photosKey, referenceWidth, referenceHeight]);

  /** The divider drag in progress: its pointer, and where on the line it was grabbed. */
  const dividerDrag = useRef<{ id: number; offset: number } | null>(null);

  function dividerPercent(handle: HTMLElement, clientX: number): number | null {
    const canvas = handle.parentElement;
    if (!canvas) return null;
    const { left, width } = canvas.getBoundingClientRect();
    if (width <= 0) return null;
    return ((clientX - left) / width) * 100;
  }

  // The divider never pans: its events stop here, before the canvas.
  const dividerHandlers = {
    onPointerDown(event: PointerEvent<HTMLDivElement>) {
      event.stopPropagation();
      if (event.pointerType === "mouse" && event.button !== 0) return;
      const at = dividerPercent(event.currentTarget, event.clientX);
      if (at === null) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      dividerDrag.current = { id: event.pointerId, offset: at - position };
    },
    onPointerMove(event: PointerEvent<HTMLDivElement>) {
      event.stopPropagation();
      const drag = dividerDrag.current;
      if (!drag || drag.id !== event.pointerId) return;
      const at = dividerPercent(event.currentTarget, event.clientX);
      if (at !== null) setPosition(clampPercent(at - drag.offset));
    },
    onPointerUp(event: PointerEvent<HTMLDivElement>) {
      event.stopPropagation();
      if (dividerDrag.current?.id === event.pointerId) {
        dividerDrag.current = null;
      }
    },
    onPointerCancel(event: PointerEvent<HTMLDivElement>) {
      event.stopPropagation();
      dividerDrag.current = null;
    },
  };

  const left = `${position}%`;
  const canvasClass = "absolute inset-0 rounded-lg";

  /** One photo on its own canvas, with its badge as the figure's caption. */
  function pane(side: Side, src: string, caption: string, id: string) {
    return (
      <figure key={side} aria-labelledby={id} className="relative m-0 min-w-0">
        <ImageCanvas
          viewport={viewport}
          label={`${caption} photo`}
          className={canvasClass}
        >
          <CanvasImage
            viewport={viewport}
            src={src}
            alt={side === "original" ? "Original photo" : "Restored photo"}
            {...sizeProps(src)}
          />
        </ImageCanvas>
        <figcaption>
          <Badge
            id={id}
            variant="outline"
            className={cn(BADGE, side === "original" ? "left-2" : "right-2")}
          >
            {caption}
          </Badge>
        </figcaption>
      </figure>
    );
  }

  let stage;
  if (!restoredSrc) {
    stage = (
      <ImageCanvas viewport={viewport} label="Photo" className={canvasClass}>
        <CanvasImage
          viewport={viewport}
          src={originalSrc}
          alt="Original photo"
          {...sizeProps(originalSrc)}
        />
      </ImageCanvas>
    );
  } else if (mode === "slider") {
    stage = (
      <ImageCanvas
        viewport={viewport}
        label="Before and after"
        className={canvasClass}
      >
        <CanvasImage
          viewport={viewport}
          src={originalSrc}
          alt="Original photo"
          {...sizeProps(originalSrc)}
        />
        <div
          data-testid="restored-layer"
          className="absolute inset-0"
          style={{ clipPath: `inset(0 0 0 ${position}%)` }}
        >
          <CanvasImage
            viewport={viewport}
            src={restoredSrc}
            alt="Restored photo"
            {...sizeProps(restoredSrc)}
          />
        </div>
        {/* The badges are visual only: the range input names both sides.
            Each is clipped to its side and hidden once that side is covered. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}
        >
          {position > 0 && (
            <Badge
              data-testid="before-badge"
              variant="outline"
              className={cn(BADGE, "left-2")}
            >
              Before
            </Badge>
          )}
        </div>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{ clipPath: `inset(0 0 0 ${position}%)` }}
        >
          {position < 100 && (
            <Badge
              data-testid="after-badge"
              variant="outline"
              className={cn(BADGE, "right-2")}
            >
              After
            </Badge>
          )}
        </div>
        {/* The keyboard and screen reader control: invisible, on the
            divider, so its focus ring shows on the handle (peer). */}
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
          style={{ left }}
        />
        {/* The whole line is the drag target: a 44px wide strip. */}
        <div
          data-testid="compare-divider"
          aria-hidden="true"
          className="absolute inset-y-0 flex w-11 -translate-x-1/2 cursor-ew-resize touch-none justify-center"
          style={{ left }}
          {...dividerHandlers}
        >
          <div className="bg-background ring-foreground/20 h-full w-0.5 ring-1" />
        </div>
        {/* Centered on the visible canvas, not on the photo. */}
        <span
          aria-hidden="true"
          className="bg-background text-foreground peer-focus-visible:ring-ring/50 pointer-events-none absolute top-1/2 flex size-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border shadow-sm peer-focus-visible:ring-3"
          style={{ left }}
        >
          <ChevronsLeftRightIcon className="size-4" />
        </span>
      </ImageCanvas>
    );
  } else if (mode === "side-by-side") {
    stage = (
      <div className="absolute inset-0 grid grid-cols-2 gap-2">
        {pane("original", originalSrc, "Before", beforeId)}
        {pane("restored", restoredSrc, "After", afterId)}
      </div>
    );
  } else {
    stage = (
      <div className="absolute inset-0 grid">
        {mode === "original"
          ? pane("original", originalSrc, "Before", beforeId)
          : pane("restored", restoredSrc, "After", afterId)}
      </div>
    );
  }

  return (
    <div
      ref={viewport.fullscreenRef}
      data-testid="compare-stage"
      className={cn(
        "[&:fullscreen]:bg-background flex h-full min-h-0 w-full flex-col gap-2 [&:fullscreen]:p-2",
        viewport.isFallbackFullscreen &&
          "bg-background fixed inset-0 z-50 h-dvh p-2",
        className,
      )}
    >
      {controls && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {hasRestored && (
            <CompareModeToggle mode={mode} onModeChange={changeMode} />
          )}
          <ZoomControls viewport={viewport} className="ml-auto" />
        </div>
      )}
      <div className="relative min-h-64 flex-1">{stage}</div>
      <div className="flex justify-between gap-2">
        <SizeText side="original" sizes={sizes} />
        <SizeText side="restored" sizes={sizes} />
      </div>
    </div>
  );
}
