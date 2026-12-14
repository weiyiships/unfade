"use client";

import {
  type Dispatch,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import {
  type CanvasAction,
  type CanvasState,
  INITIAL_CANVAS,
  canvasReducer,
  fitScale,
  zoomLimits,
  zoomPercent,
} from "@/lib/domain/viewport";

/**
 * The image canvas's shared viewport (#68): one transform for every image
 * and pane of a comparison, plus the zoom and fullscreen actions.
 *
 * Call it where the controls live and pass the result to `CompareImages`
 * (`viewport` prop) and `ZoomControls`, so a toolbar can drive the canvas.
 * Every action is stable across renders, so keyboard shortcuts can call
 * them later.
 */
export type ImageViewport = {
  state: CanvasState;
  dispatch: Dispatch<CanvasAction>;
  /** True once an image and the canvas have both been measured. */
  ready: boolean;
  /** On-screen zoom relative to the reference image's pixels ("133%"). */
  zoomLabel: string;
  canZoomIn: boolean;
  canZoomOut: boolean;
  zoomIn: () => void;
  zoomOut: () => void;
  fit: () => void;
  /** 100%: one reference-image pixel per CSS pixel. */
  actualSize: () => void;
  /** Zoom to a scale (1 is 100%) around the canvas center. */
  zoomTo: (scale: number) => void;
  isFullscreen: boolean;
  /** True when the browser has no Fullscreen API and CSS stands in. */
  isFallbackFullscreen: boolean;
  toggleFullscreen: () => void;
  /** Attach to the element that goes fullscreen (the canvas and its controls). */
  fullscreenRef: (element: HTMLElement | null) => void;
  /** Space is held (#76): drag pans anywhere on the canvas, divider included. */
  panOverride: boolean;
  setPanOverride: (on: boolean) => void;
};

/** Scales this close count as the same, for disabling zoom buttons. */
const EPSILON = 1e-6;

export function useImageViewport(): ImageViewport {
  const [state, dispatch] = useReducer(canvasReducer, INITIAL_CANVAS);
  const target = useRef<HTMLElement | null>(null);
  const [nativeFullscreen, setNativeFullscreen] = useState(false);
  const [fallbackFullscreen, setFallbackFullscreen] = useState(false);
  const [panOverride, setPanOverride] = useState(false);

  useEffect(() => {
    const sync = () =>
      setNativeFullscreen(
        target.current !== null &&
          document.fullscreenElement === target.current,
      );
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);

  // The browser exits real fullscreen on Escape; the CSS fallback needs this.
  useEffect(() => {
    if (!fallbackFullscreen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFallbackFullscreen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [fallbackFullscreen]);

  const fullscreenRef = useCallback((element: HTMLElement | null) => {
    target.current = element;
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      void document.exitFullscreen();
      return;
    }
    if (fallbackFullscreen) {
      setFallbackFullscreen(false);
      return;
    }
    const element = target.current;
    if (
      element &&
      document.fullscreenEnabled &&
      typeof element.requestFullscreen === "function"
    ) {
      element.requestFullscreen().catch(() => setFallbackFullscreen(true));
    } else {
      setFallbackFullscreen(true);
    }
  }, [fallbackFullscreen]);

  const actions = useMemo(
    () => ({
      zoomIn: () => dispatch({ type: "zoomStep", direction: "in" }),
      zoomOut: () => dispatch({ type: "zoomStep", direction: "out" }),
      fit: () => dispatch({ type: "fit" }),
      actualSize: () => dispatch({ type: "zoomTo", scale: 1 }),
      zoomTo: (scale: number) => dispatch({ type: "zoomTo", scale }),
    }),
    [],
  );

  const { content, container, viewport } = state;
  const limits =
    content && container ? zoomLimits(fitScale(content, container)) : null;

  return {
    state,
    dispatch,
    ready: viewport !== null,
    zoomLabel: viewport ? zoomPercent(viewport.scale) : "–",
    canZoomIn:
      viewport !== null &&
      limits !== null &&
      viewport.scale < limits.max - EPSILON,
    canZoomOut:
      viewport !== null &&
      limits !== null &&
      viewport.scale > limits.min + EPSILON,
    ...actions,
    isFullscreen: nativeFullscreen || fallbackFullscreen,
    isFallbackFullscreen: fallbackFullscreen,
    toggleFullscreen,
    fullscreenRef,
    panOverride,
    setPanOverride,
  };
}
