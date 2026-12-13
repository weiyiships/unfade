/**
 * Viewport math for the image canvas (#68): fit, cursor-anchored zoom, pan
 * clamping, pinch, and mapping between image and screen coordinates.
 *
 * The canvas draws the image (or both images of a comparison) into one box
 * the size of the reference image, in CSS pixels, and moves it with
 * `translate(x, y) scale(scale)` from the top-left corner. So `scale` is
 * on-screen CSS pixels per reference-image pixel (1 is 100%), and `x`, `y`
 * are where the image's top-left corner sits in the container. Every image
 * drawn into that box shares the transform, whatever its own pixel size.
 *
 * Pure functions only: no React, no DOM.
 */

export type Size = { width: number; height: number };
export type Point = { x: number; y: number };
export type Viewport = { scale: number; x: number; y: number };

/** The most the canvas magnifies, unless the photo is tiny (see zoomLimits). */
export const MAX_SCALE = 8;

/** However small the photo, zoom reaches at least this many times fit. */
const FIT_ZOOM_RANGE = 4;

/** Zoom presets offered next to Fit to view: 100%, 200%, 400%. */
export const ZOOM_PRESETS = [1, 2, 4] as const;

/** Zoom in and out buttons step through these scales. */
const ZOOM_LADDER = [
  0.05, 0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8,
] as const;
/** Past the ladder's ends, each step multiplies or divides by this. */
const STEP_FACTOR = 1.5;
/** Scales this close count as equal when stepping. */
const EPSILON = 1e-6;

/** Wheel pixels per line and per page, for `deltaMode` 1 and 2. */
const LINE_PX = 16;
const PAGE_PX = 800;
/** Zoom sensitivity per wheel pixel: a mouse wheel, and a trackpad pinch. */
const WHEEL_RATE = 0.0015;
const PINCH_RATE = 0.01;
/** The most one wheel event zooms in (or, inverted, out). */
const MAX_WHEEL_FACTOR = 2;

const isEmpty = (size: Size) => !(size.width > 0 && size.height > 0);

/** The scale at which the whole image fits the container. */
export function fitScale(content: Size, container: Size): number {
  if (isEmpty(content) || isEmpty(container)) return 1;
  return Math.min(
    container.width / content.width,
    container.height / content.height,
  );
}

/** The whole image, fitted and centered. */
export function fitViewport(content: Size, container: Size): Viewport {
  const scale = fitScale(content, container);
  return {
    scale,
    x: (container.width - content.width * scale) / 2,
    y: (container.height - content.height * scale) / 2,
  };
}

/**
 * How far the canvas zooms out and in: down to half of fit or 100%,
 * whichever is smaller, and up to 800% or four times fit, whichever is
 * larger (so a tiny photo can still be inspected closely).
 */
export function zoomLimits(fit: number): { min: number; max: number } {
  return {
    min: Math.min(fit, 1) / 2,
    max: Math.max(fit * FIT_ZOOM_RANGE, MAX_SCALE),
  };
}

/** Where an image point appears on screen. */
export function imageToScreen(vp: Viewport, p: Point): Point {
  return { x: vp.x + p.x * vp.scale, y: vp.y + p.y * vp.scale };
}

/** Which image point (in reference-image pixels) is under a screen point. */
export function screenToImage(vp: Viewport, p: Point): Point {
  return { x: (p.x - vp.x) / vp.scale, y: (p.y - vp.y) / vp.scale };
}

/** The image point under a screen point, from 0 to 1 across the image. */
export function screenToNormalized(
  vp: Viewport,
  content: Size,
  p: Point,
): Point {
  if (isEmpty(content)) return { x: 0, y: 0 };
  const image = screenToImage(vp, p);
  return { x: image.x / content.width, y: image.y / content.height };
}

/** Zooms to `scale`, keeping the image point under `anchor` where it is. */
export function zoomAt(vp: Viewport, scale: number, anchor: Point): Viewport {
  const image = screenToImage(vp, anchor);
  return {
    scale,
    x: anchor.x - image.x * scale,
    y: anchor.y - image.y * scale,
  };
}

function clampScale(scale: number, content: Size, container: Size): number {
  const { min, max } = zoomLimits(fitScale(content, container));
  return Math.min(max, Math.max(min, scale));
}

function clampAxis(offset: number, length: number, room: number): number {
  // Smaller than the container: centered. Larger: no gap at either edge.
  if (length <= room) return (room - length) / 2;
  return Math.min(0, Math.max(room - length, offset));
}

/** Keeps the scale within the limits and the image where it can be seen. */
export function clampViewport(
  vp: Viewport,
  content: Size,
  container: Size,
): Viewport {
  const scale = clampScale(vp.scale, content, container);
  return {
    scale,
    x: clampAxis(vp.x, content.width * scale, container.width),
    y: clampAxis(vp.y, content.height * scale, container.height),
  };
}

/** The next zoom button scale from `scale`, in or out. */
export function nextZoomStep(scale: number, direction: "in" | "out"): number {
  if (direction === "in") {
    const next = ZOOM_LADDER.find((s) => s > scale + EPSILON);
    return next ?? scale * STEP_FACTOR;
  }
  const next = [...ZOOM_LADDER].reverse().find((s) => s < scale - EPSILON);
  return next ?? scale / STEP_FACTOR;
}

/**
 * How much one wheel event zooms. Browsers send a trackpad pinch as a wheel
 * event with `ctrlKey`, in small deltas, so it gets a higher rate.
 */
export function wheelZoomFactor(event: {
  deltaY: number;
  deltaMode: number;
  ctrlKey: boolean;
}): number {
  const unit =
    event.deltaMode === 1 ? LINE_PX : event.deltaMode === 2 ? PAGE_PX : 1;
  const rate = event.ctrlKey ? PINCH_RATE : WHEEL_RATE;
  const factor = Math.exp(-event.deltaY * unit * rate);
  return Math.min(MAX_WHEEL_FACTOR, Math.max(1 / MAX_WHEEL_FACTOR, factor));
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const midpoint = (a: Point, b: Point) => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
});

/**
 * A two-finger pinch: scales by the change in distance between the fingers
 * and keeps the image point under their starting midpoint under their
 * current midpoint, so it zooms and pans in one gesture.
 */
export function pinchViewport(
  start: Viewport,
  from: readonly [Point, Point],
  to: readonly [Point, Point],
): Viewport {
  const before = distance(from[0], from[1]);
  const scale =
    before > 0 ? (start.scale * distance(to[0], to[1])) / before : start.scale;
  const image = screenToImage(start, midpoint(from[0], from[1]));
  const anchor = midpoint(to[0], to[1]);
  return {
    scale,
    x: anchor.x - image.x * scale,
    y: anchor.y - image.y * scale,
  };
}

/** The zoom readout: "100%", "133%", and one decimal below 10% ("5.7%"). */
export function zoomPercent(scale: number): string {
  const percent = scale * 100;
  return percent < 10
    ? `${Number(percent.toFixed(1))}%`
    : `${Math.round(percent)}%`;
}

/** Everything the canvas knows about what it shows and where. */
export type CanvasState = {
  /** The reference image's pixel size, once it has loaded. */
  content: Size | null;
  /** The canvas's size on screen, once measured. */
  container: Size | null;
  /** The transform, once both sizes are known. */
  viewport: Viewport | null;
  /** True while the canvas follows Fit to view (it refits on resize). */
  fitted: boolean;
};

export const INITIAL_CANVAS: CanvasState = {
  content: null,
  container: null,
  viewport: null,
  fitted: true,
};

export type CanvasAction =
  | { type: "setContent"; size: Size }
  | { type: "setContainer"; size: Size }
  /** A new image or result: forget the old size and fit the next one. */
  | { type: "reset" }
  | { type: "fit" }
  /** Zoom to a scale at a container point (its center by default). */
  | { type: "zoomTo"; scale: number; at?: Point }
  | { type: "zoomBy"; factor: number; at?: Point }
  | { type: "zoomStep"; direction: "in" | "out"; at?: Point }
  | { type: "panBy"; dx: number; dy: number }
  | {
      type: "pinch";
      start: Viewport;
      from: readonly [Point, Point];
      to: readonly [Point, Point];
    };

const sameSize = (a: Size | null, b: Size) =>
  a !== null && a.width === b.width && a.height === b.height;

const sameViewport = (a: Viewport, b: Viewport) =>
  a.scale === b.scale && a.x === b.x && a.y === b.y;

const center = (size: Size): Point => ({
  x: size.width / 2,
  y: size.height / 2,
});

/** Fitted, if both sizes are known; otherwise no viewport yet. */
function withFit(state: CanvasState): CanvasState {
  const { content, container } = state;
  return {
    ...state,
    fitted: true,
    viewport: content && container ? fitViewport(content, container) : null,
  };
}

/** The user's own zoom or pan: the canvas stops following Fit to view. */
function moved(state: CanvasState, next: Viewport): CanvasState {
  const { content, container, viewport } = state;
  if (!content || !container || !viewport) return state;
  const clamped = clampViewport(next, content, container);
  if (sameViewport(clamped, viewport)) return state;
  return { ...state, fitted: false, viewport: clamped };
}

function zoomTo(state: CanvasState, scale: number, at?: Point): CanvasState {
  const { content, container, viewport } = state;
  if (!content || !container || !viewport) return state;
  // Clamp the scale first, so the anchor stays put at the limits too.
  const clamped = clampScale(scale, content, container);
  return moved(state, zoomAt(viewport, clamped, at ?? center(container)));
}

/** All viewport changes, so the canvas and its controls agree. */
export function canvasReducer(
  state: CanvasState,
  action: CanvasAction,
): CanvasState {
  switch (action.type) {
    case "setContent": {
      const { size } = action;
      if (isEmpty(size) || sameSize(state.content, size)) return state;
      const { content: old, container, viewport } = state;
      const next = { ...state, content: size };
      if (state.fitted || !old || !container || !viewport) return withFit(next);
      // A larger reference image arrived (the restored photo after the
      // original): keep the same view on screen at the new pixel scale.
      const scale = (viewport.scale * old.width) / size.width;
      return {
        ...next,
        viewport: clampViewport({ ...viewport, scale }, size, container),
      };
    }
    case "setContainer": {
      const { size } = action;
      if (isEmpty(size) || sameSize(state.container, size)) return state;
      const { container: old, content, viewport } = state;
      const next = { ...state, container: size };
      if (state.fitted || !old || !content || !viewport) return withFit(next);
      // Keep the user's zoom and the image point at the center.
      const image = screenToImage(viewport, center(old));
      const anchor = center(size);
      const vp = {
        scale: viewport.scale,
        x: anchor.x - image.x * viewport.scale,
        y: anchor.y - image.y * viewport.scale,
      };
      return { ...next, viewport: clampViewport(vp, content, size) };
    }
    case "reset":
      return { ...state, content: null, viewport: null, fitted: true };
    case "fit":
      return withFit(state);
    case "zoomTo":
      return zoomTo(state, action.scale, action.at);
    case "zoomBy":
      if (!state.viewport) return state;
      return zoomTo(state, state.viewport.scale * action.factor, action.at);
    case "zoomStep":
      if (!state.viewport) return state;
      return zoomTo(
        state,
        nextZoomStep(state.viewport.scale, action.direction),
        action.at,
      );
    case "panBy": {
      const { viewport } = state;
      if (!viewport) return state;
      return moved(state, {
        ...viewport,
        x: viewport.x + action.dx,
        y: viewport.y + action.dy,
      });
    }
    case "pinch":
      if (!state.viewport) return state;
      return moved(state, pinchViewport(action.start, action.from, action.to));
  }
}
