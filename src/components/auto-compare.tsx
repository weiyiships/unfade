"use client";

import { ChevronsLeftRightIcon } from "lucide-react";
import Image, { type StaticImageData } from "next/image";
import { type PointerEvent, useCallback, useEffect, useRef } from "react";

/** How long after the last interaction the tile starts easing back. */
export const RESUME_DELAY_MS = 800;
/** How long the ease back to the original takes; matches the CSS transition. */
export const RETURN_MS = 700;
/**
 * Dispatched (bubbling) by a tile that stops playing before its reveal ends:
 * someone took it over or it scrolled away. `AutoCompareGroup` then moves on.
 */
export const RELEASE_EVENT = "auto-compare-release";

type Mode = "auto" | "manual" | "returning";

const clamp = (value: number) => Math.min(100, Math.max(0, value));

/** Stops a reveal in progress and tells the group the turn is free. */
function releaseTurn(root: HTMLElement) {
  if (!("playing" in root.dataset)) return;
  delete root.dataset.playing;
  root.dispatchEvent(new Event(RELEASE_EVENT, { bubbles: true }));
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * A before and after photo that can play a comparison: the restored photo
 * wipes in from the left over the original, pauses halfway, holds, and wipes
 * back out (the `auto-compare-*` keyframes in globals.css, 6.8s). It plays
 * once each time it has `data-playing`, which `AutoCompareGroup` sets on one
 * tile at a time; otherwise it rests on the original.
 *
 * - The box is 8:9, the photos' own shape (720 × 810), so both layers fill
 *   it exactly: nothing is cropped, there are no empty bands, the layers
 *   line up, and nothing moves but the clip.
 * * - The reveal is pure CSS. Interaction state lives in data attributes and
 *   the `--pos` custom property, written straight to the DOM, so neither
 *   playing nor dragging re-renders.
 * - Hovering pauses a reveal. Dragging (mouse, pen, or a sideways touch) or
 *   focusing the slider takes over the divider and gives up the turn; when
 *   the interaction ends, the tile eases back to the original.
 * - In a hidden tab a reveal pauses; scrolling off screen gives up the turn.
 *   With reduced motion nothing plays: the tile is a still 50/50 split that
 *   can be moved by hand.
 * - Keyboard and screen readers get a visually hidden native range input.
 *
 * Lighter than `CompareImages`, which is the editor's zoomable canvas.
 */
export function AutoCompare({
  before,
  after,
  beforeAlt,
  afterAlt,
  label,
  sizes,
}: {
  before: StaticImageData;
  after: StaticImageData;
  beforeAlt: string;
  afterAlt: string;
  /** Names the slider: "Compare before and after: <label>". */
  label: string;
  sizes: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const interaction = useRef({
    hovered: false,
    focused: false,
    /** The pointer driving the divider, once it has moved it. */
    dragging: null as number | null,
    /** A pointer that is down but has not taken the divider yet. */
    pending: null as number | null,
    timer: undefined as ReturnType<typeof setTimeout> | undefined,
  });

  const setMode = useCallback((mode: Mode) => {
    const root = rootRef.current;
    if (root) root.dataset.mode = mode;
  }, []);

  const setPosition = useCallback((percent: number) => {
    const root = rootRef.current;
    const input = inputRef.current;
    const value = Math.round(clamp(percent));
    root?.style.setProperty("--pos", `${value}%`);
    if (input) {
      input.value = String(value);
      input.setAttribute(
        "aria-valuetext",
        `${value}% restored, ${100 - value}% original`,
      );
    }
  }, []);

  const takeOver = useCallback(() => {
    clearTimeout(interaction.current.timer);
    setMode("manual");
    const root = rootRef.current;
    if (root) releaseTurn(root);
  }, [setMode]);

  /** Once nothing holds the tile, ease back to the original and loop again. */
  const resumeWhenIdle = useCallback(() => {
    const state = interaction.current;
    if (state.hovered || state.focused || state.dragging !== null) return;
    if (rootRef.current?.dataset.mode === "auto") return;
    clearTimeout(state.timer);
    state.timer = setTimeout(() => {
      // Reduced motion: no loop to return to, so leave the divider be.
      if (prefersReducedMotion()) return;
      setMode("returning");
      setPosition(0);
      state.timer = setTimeout(() => setMode("auto"), RETURN_MS);
    }, RESUME_DELAY_MS);
  }, [setMode, setPosition]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const state = interaction.current;
    const flag = (name: string, on: boolean) => {
      if (on) root.dataset[name] = "";
      else delete root.dataset[name];
    };
    const onVisibility = () => flag("tabHidden", document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    let observer: IntersectionObserver | undefined;
    if (typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(([entry]) => {
        if (!entry) return;
        flag("offscreen", !entry.isIntersecting);
        if (!entry.isIntersecting) releaseTurn(root);
      });
      observer.observe(root);
    }
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      observer?.disconnect();
      clearTimeout(state.timer);
    };
  }, []);

  function percentAt(clientX: number): number | null {
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return null;
    return ((clientX - rect.left) / rect.width) * 100;
  }

  function drag(event: PointerEvent<HTMLDivElement>) {
    const at = percentAt(event.clientX);
    if (at === null) return;
    const state = interaction.current;
    state.pending = null;
    state.dragging = event.pointerId;
    takeOver();
    setPosition(at);
  }

  const handlers = {
    onPointerEnter() {
      interaction.current.hovered = true;
      if (rootRef.current) rootRef.current.dataset.paused = "";
    },
    onPointerLeave() {
      interaction.current.hovered = false;
      if (rootRef.current) delete rootRef.current.dataset.paused;
      resumeWhenIdle();
    },
    onPointerDown(event: PointerEvent<HTMLDivElement>) {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      // A touch may be the start of a scroll (touch-action: pan-y), so it
      // takes the divider only once it moves sideways; a mouse or pen
      // jumps the divider to the press.
      if (event.pointerType === "touch") {
        interaction.current.pending = event.pointerId;
      } else {
        drag(event);
      }
    },
    onPointerMove(event: PointerEvent<HTMLDivElement>) {
      const { dragging, pending } = interaction.current;
      if (event.pointerId === dragging || event.pointerId === pending) {
        drag(event);
      }
    },
    onPointerUp(event: PointerEvent<HTMLDivElement>) {
      endDrag(event.pointerId);
    },
    onPointerCancel(event: PointerEvent<HTMLDivElement>) {
      endDrag(event.pointerId);
    },
  };

  function endDrag(pointerId: number) {
    const state = interaction.current;
    if (state.pending === pointerId) state.pending = null;
    if (state.dragging !== pointerId) return;
    state.dragging = null;
    resumeWhenIdle();
  }

  return (
    <div
      ref={rootRef}
      data-slot="auto-compare"
      data-testid="auto-compare"
      data-mode="auto"
      className="auto-compare group/compare bg-muted relative aspect-[8/9] w-full cursor-ew-resize touch-pan-y overflow-hidden rounded-md select-none"
      {...handlers}
    >
      <Image
        src={before}
        alt={beforeAlt}
        fill
        sizes={sizes}
        loading="lazy"
        draggable={false}
        className="object-cover"
      />
      <div className="auto-compare-after absolute inset-0">
        <Image
          src={after}
          alt={afterAlt}
          fill
          sizes={sizes}
          loading="lazy"
          draggable={false}
          className="object-cover"
        />
      </div>
      <input
        ref={inputRef}
        type="range"
        min={0}
        max={100}
        step={1}
        defaultValue={50}
        aria-label={`Compare before and after: ${label}`}
        aria-valuetext="50% restored, 50% original"
        onFocus={(event) => {
          interaction.current.focused = true;
          takeOver();
          setPosition(Number(event.currentTarget.value));
        }}
        onChange={(event) => {
          takeOver();
          setPosition(Number(event.currentTarget.value));
        }}
        onBlur={() => {
          interaction.current.focused = false;
          resumeWhenIdle();
        }}
        className="pointer-events-none absolute inset-0 size-full opacity-0"
      />
      {/* Spans the tile so translateX(--pos) moves the line across it. */}
      <div
        aria-hidden="true"
        className="auto-compare-divider pointer-events-none absolute inset-0"
      >
        <div className="auto-compare-line bg-background/80 absolute inset-y-0 left-0 w-px -translate-x-1/2 shadow-sm">
          {/* 24px; quiet during autoplay, full strength once someone takes over. */}
          <span className="bg-background/90 text-foreground group-has-[input:focus-visible]/compare:ring-ring/50 absolute top-1/2 left-1/2 flex size-6 -translate-1/2 items-center justify-center rounded-full opacity-60 shadow-sm backdrop-blur-sm transition-opacity duration-300 group-has-[input:focus-visible]/compare:opacity-100 group-has-[input:focus-visible]/compare:ring-3 group-data-paused/compare:opacity-100 group-data-[mode=manual]/compare:opacity-100">
            <ChevronsLeftRightIcon className="size-3" />
          </span>
        </div>
      </div>
    </div>
  );
}
