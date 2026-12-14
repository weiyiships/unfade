"use client";

import {
  type ComponentProps,
  type PointerEvent,
  type ReactNode,
  useLayoutEffect,
  useRef,
} from "react";
import type { Point, Viewport } from "@/lib/domain/viewport";
import { wheelZoomFactor } from "@/lib/domain/viewport";
import { cn } from "@/lib/utils";
import type { ImageViewport } from "./use-image-viewport";

/** A point relative to an element's top-left corner. */
function localPoint(
  element: Element,
  event: { clientX: number; clientY: number },
): Point {
  const rect = element.getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

/**
 * The surface that owns zoom and pan (#68). It fills the box it is given,
 * never scrolls (`overflow: hidden`), and moves its images with a CSS
 * transform, so zooming never changes the layout around it.
 *
 * - Drag (mouse, pen, or one finger) pans, with pointer capture.
 * - The wheel and a trackpad pinch (a `ctrlKey` wheel) zoom at the cursor.
 * - Two fingers pinch to zoom and pan. `touch-action: none` is set here
 *   only, so the rest of the page keeps the browser's own gestures.
 *
 * Several canvases can share one `viewport` (side by side); each reports its
 * own size, and they are laid out at the same size.
 */
export function ImageCanvas({
  viewport,
  label,
  className,
  children,
}: {
  viewport: ImageViewport;
  /** The region's accessible name. */
  label: string;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const { dispatch } = viewport;
  /** Pointers held down on the canvas, by id, at their latest point. */
  const pointers = useRef(new Map<number, Point>());
  /** The pinch in progress: the viewport and finger points it started from. */
  const pinch = useRef<{ start: Viewport; from: [Point, Point] } | null>(null);
  const current = viewport.state.viewport;

  // Measure the canvas, and again whenever it resizes (window, fullscreen,
  // or a layout change around it).
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () =>
      dispatch({
        type: "setContainer",
        size: { width: element.clientWidth, height: element.clientHeight },
      });
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [dispatch]);

  // A native listener: React's wheel listener is passive, so it couldn't
  // stop the page from scrolling while the canvas zooms.
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      dispatch({
        type: "zoomBy",
        factor: wheelZoomFactor(event),
        at: localPoint(element, event),
      });
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [dispatch]);

  function startPinch() {
    const [a, b] = [...pointers.current.values()];
    pinch.current = current && a && b ? { start: current, from: [a, b] } : null;
  }

  function release(event: PointerEvent<HTMLDivElement>) {
    if (!pointers.current.delete(event.pointerId)) return;
    // Three fingers down to two starts a new pinch; fewer ends it.
    if (pointers.current.size === 2) startPinch();
    else pinch.current = null;
  }

  return (
    <div
      ref={ref}
      role="region"
      aria-label={label}
      // Focusable, with a visible ring (#77), so keyboard users can reach
      // the photo and the canvas's keyboard shortcuts.
      tabIndex={0}
      data-slot="image-canvas"
      className={cn(
        "bg-muted focus-visible:ring-ring relative size-full min-h-0 cursor-grab touch-none overflow-hidden outline-none select-none focus-visible:ring-3 active:cursor-grabbing",
        className,
      )}
      onPointerDown={(event) => {
        if (event.pointerType === "mouse" && event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        pointers.current.set(
          event.pointerId,
          localPoint(event.currentTarget, event),
        );
        if (pointers.current.size === 2) startPinch();
      }}
      onPointerMove={(event) => {
        const previous = pointers.current.get(event.pointerId);
        if (!previous) return;
        const point = localPoint(event.currentTarget, event);
        pointers.current.set(event.pointerId, point);
        if (pointers.current.size >= 2) {
          const [a, b] = [...pointers.current.values()];
          if (pinch.current && a && b) {
            dispatch({ type: "pinch", ...pinch.current, to: [a, b] });
          }
          return;
        }
        dispatch({
          type: "panBy",
          dx: point.x - previous.x,
          dy: point.y - previous.y,
        });
      }}
      onPointerUp={release}
      onPointerCancel={release}
    >
      {children}
      {viewport.panOverride && (
        // Space held (#76): a grab surface over everything, divider
        // included; its pointer events bubble up to the pan above.
        <div
          aria-hidden="true"
          data-testid="pan-override"
          className="absolute inset-0 z-10 cursor-grab active:cursor-grabbing"
        />
      )}
    </div>
  );
}

/**
 * One image drawn into the shared box: the reference image's size, moved by
 * the shared transform. Any image (original or a 2× or 4× result) stretches
 * to that box, so all of them line up pixel for pixel.
 */
export function CanvasImage({
  viewport,
  className,
  ...img
}: { viewport: ImageViewport } & Omit<ComponentProps<"img">, "style">) {
  const { content, viewport: vp } = viewport.state;
  return (
    <div
      data-testid="canvas-transform"
      className="pointer-events-none absolute top-0 left-0 origin-top-left"
      style={{
        width: content?.width ?? 0,
        height: content?.height ?? 0,
        transform: vp
          ? `translate(${vp.x}px, ${vp.y}px) scale(${vp.scale})`
          : undefined,
      }}
    >
      {/* Plain img: next/image would fetch it without the owner's cookie. */}
      {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text */}
      <img
        draggable={false}
        className={cn("block size-full max-w-none select-none", className)}
        {...img}
      />
    </div>
  );
}
