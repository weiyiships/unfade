import { describe, expect, it } from "vitest";
import {
  type CanvasState,
  INITIAL_CANVAS,
  MAX_SCALE,
  ZOOM_PRESETS,
  canvasReducer,
  clampViewport,
  fitScale,
  fitViewport,
  imageToScreen,
  nextZoomStep,
  pinchViewport,
  screenToImage,
  screenToNormalized,
  wheelZoomFactor,
  zoomAt,
  zoomLimits,
  zoomPercent,
} from "./viewport";

const IMAGE = { width: 400, height: 300 };
const CONTAINER = { width: 800, height: 400 };

/** A canvas with content and container both measured, fitted. */
function ready(
  content = IMAGE,
  container = CONTAINER,
): CanvasState & { viewport: NonNullable<CanvasState["viewport"]> } {
  const state = canvasReducer(
    canvasReducer(INITIAL_CANVAS, { type: "setContent", size: content }),
    { type: "setContainer", size: container },
  );
  if (!state.viewport) throw new Error("expected a viewport");
  return state as CanvasState & {
    viewport: NonNullable<CanvasState["viewport"]>;
  };
}

describe("fitScale", () => {
  it("scales the image to the tighter side of the container", () => {
    // 800/400 = 2, 400/300 = 1.33: the height limits it.
    expect(fitScale(IMAGE, CONTAINER)).toBeCloseTo(4 / 3);
    expect(fitScale({ width: 1600, height: 400 }, CONTAINER)).toBe(0.5);
  });

  it("is 1 when either size is empty, so nothing divides by zero", () => {
    expect(fitScale({ width: 0, height: 0 }, CONTAINER)).toBe(1);
    expect(fitScale(IMAGE, { width: 0, height: 300 })).toBe(1);
  });
});

describe("fitViewport", () => {
  it("centers the fitted image in the container", () => {
    const vp = fitViewport(IMAGE, CONTAINER);

    expect(vp.scale).toBeCloseTo(4 / 3);
    // 400 × 4/3 = 533.33 wide in an 800 container: 133.33 on each side.
    expect(vp.x).toBeCloseTo((800 - 400 * (4 / 3)) / 2);
    expect(vp.y).toBeCloseTo(0);
  });
});

describe("zoomLimits", () => {
  it("allows half of the smaller of fit and 100%, up to 800%", () => {
    expect(zoomLimits(0.2)).toEqual({ min: 0.1, max: MAX_SCALE });
    expect(zoomLimits(1.5)).toEqual({ min: 0.5, max: MAX_SCALE });
  });

  it("lets a tiny photo zoom to four times fit", () => {
    expect(zoomLimits(3)).toEqual({ min: 0.5, max: 12 });
    expect(zoomLimits(20)).toEqual({ min: 0.5, max: 80 });
  });
});

describe("zoomAt", () => {
  it("keeps the image point under the cursor fixed", () => {
    const vp = { scale: 1, x: 50, y: 20 };
    const cursor = { x: 210, y: 140 };
    const before = screenToImage(vp, cursor);

    const zoomed = zoomAt(vp, 3, cursor);

    expect(zoomed.scale).toBe(3);
    const after = screenToImage(zoomed, cursor);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });
});

describe("coordinate mapping", () => {
  const vp = { scale: 2, x: 10, y: -30 };

  it("maps image to screen and back", () => {
    const screen = imageToScreen(vp, { x: 100, y: 50 });
    expect(screen).toEqual({ x: 210, y: 70 });
    expect(screenToImage(vp, screen)).toEqual({ x: 100, y: 50 });
  });

  it("gives image-normalized coordinates (0 to 1 across the image)", () => {
    // The image's far corner is at 10 + 400 × 2, -30 + 300 × 2.
    expect(screenToNormalized(vp, IMAGE, { x: 810, y: 570 })).toEqual({
      x: 1,
      y: 1,
    });
    expect(screenToNormalized(vp, IMAGE, { x: 410, y: 270 })).toEqual({
      x: 0.5,
      y: 0.5,
    });
  });

  it("returns the origin for an empty image", () => {
    expect(
      screenToNormalized(vp, { width: 0, height: 0 }, { x: 5, y: 5 }),
    ).toEqual({ x: 0, y: 0 });
  });
});

describe("clampViewport", () => {
  it("centers an axis where the image is smaller than the container", () => {
    const vp = clampViewport({ scale: 1, x: -500, y: 900 }, IMAGE, CONTAINER);

    expect(vp).toEqual({ scale: 1, x: 200, y: 50 });
  });

  it("keeps a larger image covering the container: no empty gap at an edge", () => {
    const content = { width: 1000, height: 1000 };

    expect(
      clampViewport({ scale: 1, x: 40, y: 30 }, content, CONTAINER),
    ).toEqual({ scale: 1, x: 0, y: 0 });
    expect(
      clampViewport({ scale: 1, x: -900, y: -900 }, content, CONTAINER),
    ).toEqual({ scale: 1, x: -200, y: -600 });
    // Inside the range nothing moves.
    expect(
      clampViewport({ scale: 1, x: -100, y: -300 }, content, CONTAINER),
    ).toEqual({ scale: 1, x: -100, y: -300 });
  });

  it("clamps the scale to the zoom limits", () => {
    const fit = fitScale(IMAGE, CONTAINER);

    expect(
      clampViewport({ scale: 100, x: 0, y: 0 }, IMAGE, CONTAINER).scale,
    ).toBe(MAX_SCALE);
    expect(
      clampViewport({ scale: 0.0001, x: 0, y: 0 }, IMAGE, CONTAINER).scale,
    ).toBe(zoomLimits(fit).min);
  });
});

describe("nextZoomStep", () => {
  it("steps up and down through the ladder", () => {
    expect(nextZoomStep(1, "in")).toBe(1.5);
    expect(nextZoomStep(1, "out")).toBe(0.75);
    // From an in-between scale, to the next level in that direction.
    expect(nextZoomStep(1.2, "in")).toBe(1.5);
    expect(nextZoomStep(1.2, "out")).toBe(1);
  });

  it("goes past the ladder's ends by the same factor", () => {
    expect(nextZoomStep(100, "in")).toBeGreaterThan(100);
    expect(nextZoomStep(0.001, "out")).toBeLessThan(0.001);
  });
});

describe("wheelZoomFactor", () => {
  it("zooms in on a wheel up and out on a wheel down", () => {
    expect(
      wheelZoomFactor({ deltaY: -100, deltaMode: 0, ctrlKey: false }),
    ).toBeGreaterThan(1);
    expect(
      wheelZoomFactor({ deltaY: 100, deltaMode: 0, ctrlKey: false }),
    ).toBeLessThan(1);
    expect(wheelZoomFactor({ deltaY: 0, deltaMode: 0, ctrlKey: false })).toBe(
      1,
    );
  });

  it("is symmetric, so in and out cancel", () => {
    const up = wheelZoomFactor({ deltaY: -100, deltaMode: 0, ctrlKey: false });
    const down = wheelZoomFactor({ deltaY: 100, deltaMode: 0, ctrlKey: false });
    expect(up * down).toBeCloseTo(1);
  });

  it("treats a trackpad pinch (ctrlKey) as more sensitive than a wheel notch", () => {
    const pinch = wheelZoomFactor({ deltaY: -10, deltaMode: 0, ctrlKey: true });
    const wheel = wheelZoomFactor({
      deltaY: -10,
      deltaMode: 0,
      ctrlKey: false,
    });
    expect(pinch).toBeGreaterThan(wheel);
  });

  it("converts line and page deltas to pixels", () => {
    const pixels = wheelZoomFactor({
      deltaY: 48,
      deltaMode: 0,
      ctrlKey: false,
    });
    expect(
      wheelZoomFactor({ deltaY: 3, deltaMode: 1, ctrlKey: false }),
    ).toBeCloseTo(pixels);
    expect(
      wheelZoomFactor({ deltaY: 1, deltaMode: 2, ctrlKey: false }),
    ).toBeLessThan(pixels);
  });

  it("limits one event's zoom, so a fast flick doesn't jump", () => {
    const factor = wheelZoomFactor({
      deltaY: -100000,
      deltaMode: 0,
      ctrlKey: false,
    });
    expect(factor).toBeLessThanOrEqual(2);
  });
});

describe("pinchViewport", () => {
  it("scales by the change in finger distance around their midpoint", () => {
    const start = { scale: 1, x: 0, y: 0 };
    const from: [{ x: number; y: number }, { x: number; y: number }] = [
      { x: 100, y: 100 },
      { x: 200, y: 100 },
    ];
    const to: typeof from = [
      { x: 50, y: 100 },
      { x: 250, y: 100 },
    ];

    const vp = pinchViewport(start, from, to);

    expect(vp.scale).toBe(2);
    // The image point under the old midpoint (150, 100) stays under the new one.
    expect(screenToImage(vp, { x: 150, y: 100 })).toEqual({ x: 150, y: 100 });
  });

  it("pans with the midpoint when the fingers move together", () => {
    const start = { scale: 2, x: 10, y: 10 };
    const vp = pinchViewport(
      start,
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      [
        { x: 30, y: 40 },
        { x: 130, y: 40 },
      ],
    );

    expect(vp).toEqual({ scale: 2, x: 40, y: 50 });
  });

  it("keeps the start scale when the fingers start on one spot", () => {
    const start = { scale: 2, x: 0, y: 0 };
    const p = { x: 10, y: 10 };
    expect(pinchViewport(start, [p, p], [p, { x: 50, y: 10 }]).scale).toBe(2);
  });
});

describe("zoomPercent", () => {
  it("rounds to a whole percent, with one decimal below 10%", () => {
    expect(zoomPercent(1)).toBe("100%");
    expect(zoomPercent(4 / 3)).toBe("133%");
    expect(zoomPercent(0.0567)).toBe("5.7%");
  });
});

describe("ZOOM_PRESETS", () => {
  it("offers 100%, 200%, and 400%", () => {
    expect(ZOOM_PRESETS).toEqual([1, 2, 4]);
  });
});

describe("canvasReducer", () => {
  it("has no viewport until both the image and the container are measured", () => {
    const content = canvasReducer(INITIAL_CANVAS, {
      type: "setContent",
      size: IMAGE,
    });
    expect(content.viewport).toBeNull();

    const container = canvasReducer(INITIAL_CANVAS, {
      type: "setContainer",
      size: CONTAINER,
    });
    expect(container.viewport).toBeNull();
    // Actions on an unmeasured canvas change nothing.
    expect(
      canvasReducer(container, { type: "zoomStep", direction: "in" }),
    ).toBe(container);
    expect(canvasReducer(container, { type: "panBy", dx: 5, dy: 5 })).toBe(
      container,
    );
  });

  it("fits to view as soon as both are known", () => {
    const state = ready();

    expect(state.fitted).toBe(true);
    expect(state.viewport).toEqual(fitViewport(IMAGE, CONTAINER));
  });

  it("ignores a size that didn't change, so re-renders keep the same state", () => {
    const state = ready();

    expect(
      canvasReducer(state, { type: "setContent", size: { ...IMAGE } }),
    ).toBe(state);
    expect(
      canvasReducer(state, { type: "setContainer", size: { ...CONTAINER } }),
    ).toBe(state);
  });

  it("zooms at a point and stops fitting", () => {
    const state = ready();
    const at = { x: 400, y: 200 };
    const before = screenToImage(state.viewport, at);

    const next = canvasReducer(state, { type: "zoomTo", scale: 2, at });

    expect(next.fitted).toBe(false);
    expect(next.viewport?.scale).toBe(2);
    if (!next.viewport) throw new Error("expected a viewport");
    const after = screenToImage(next.viewport, at);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  it("zooms around the container's center when no point is given", () => {
    const state = ready();
    const center = { x: 400, y: 200 };
    const before = screenToImage(state.viewport, center);

    const next = canvasReducer(state, { type: "zoomTo", scale: 4 });
    if (!next.viewport) throw new Error("expected a viewport");

    const after = screenToImage(next.viewport, center);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  it("steps zoom in and out from the current scale", () => {
    const state = canvasReducer(ready(), { type: "zoomTo", scale: 1 });

    const zoomedIn = canvasReducer(state, {
      type: "zoomStep",
      direction: "in",
    });
    expect(zoomedIn.viewport?.scale).toBe(1.5);

    const zoomedOut = canvasReducer(state, {
      type: "zoomStep",
      direction: "out",
    });
    expect(zoomedOut.viewport?.scale).toBe(0.75);
  });

  it("zooms by a wheel factor at the cursor, within the limits", () => {
    const state = ready();

    const next = canvasReducer(state, {
      type: "zoomBy",
      factor: 1000,
      at: { x: 0, y: 0 },
    });

    expect(next.viewport?.scale).toBe(MAX_SCALE);
  });

  it("pans by a drag, clamped to the image's edges", () => {
    const state = canvasReducer(ready(), { type: "zoomTo", scale: 4 });
    if (!state.viewport) throw new Error("expected a viewport");

    const next = canvasReducer(state, { type: "panBy", dx: -30, dy: 20 });

    expect(next.viewport?.x).toBeCloseTo(state.viewport.x - 30);
    expect(next.viewport?.y).toBeCloseTo(state.viewport.y + 20);

    const far = canvasReducer(state, { type: "panBy", dx: 1e6, dy: 1e6 });
    expect(far.viewport).toMatchObject({ x: 0, y: 0 });
  });

  it("does not pan a fitted image that already fits", () => {
    const state = ready();

    expect(
      canvasReducer(state, { type: "panBy", dx: 50, dy: 50 }).viewport,
    ).toEqual(state.viewport);
  });

  it("applies a two-finger pinch from where it started", () => {
    const state = ready();
    const start = state.viewport;

    const next = canvasReducer(state, {
      type: "pinch",
      start,
      from: [
        { x: 300, y: 200 },
        { x: 500, y: 200 },
      ],
      to: [
        { x: 200, y: 200 },
        { x: 600, y: 200 },
      ],
    });

    expect(next.fitted).toBe(false);
    expect(next.viewport?.scale).toBeCloseTo(start.scale * 2);
  });

  it("returns to fit and to 100% on request", () => {
    const zoomed = canvasReducer(ready(), { type: "zoomTo", scale: 4 });

    const fitted = canvasReducer(zoomed, { type: "fit" });
    expect(fitted.fitted).toBe(true);
    expect(fitted.viewport).toEqual(fitViewport(IMAGE, CONTAINER));

    const actual = canvasReducer(fitted, { type: "zoomTo", scale: 1 });
    expect(actual.viewport?.scale).toBe(1);
  });

  it("refits when the container resizes while fitted", () => {
    const state = ready();
    const bigger = { width: 1200, height: 900 };

    const next = canvasReducer(state, { type: "setContainer", size: bigger });

    expect(next.viewport).toEqual(fitViewport(IMAGE, bigger));
  });

  it("keeps the user's zoom and the centered point when the container resizes", () => {
    const zoomed = canvasReducer(ready(), { type: "zoomTo", scale: 3 });
    if (!zoomed.viewport) throw new Error("expected a viewport");
    const centerBefore = screenToImage(zoomed.viewport, { x: 400, y: 200 });

    const half = { width: 400, height: 400 };
    const next = canvasReducer(zoomed, { type: "setContainer", size: half });
    if (!next.viewport) throw new Error("expected a viewport");

    expect(next.viewport.scale).toBe(3);
    const centerAfter = screenToImage(next.viewport, { x: 200, y: 200 });
    expect(centerAfter.x).toBeCloseTo(centerBefore.x);
    expect(centerAfter.y).toBeCloseTo(centerBefore.y);
  });

  it("keeps the on-screen view when a larger image becomes the reference", () => {
    // The original loads first; the 4× restored photo then sets the size.
    const zoomed = canvasReducer(ready(), { type: "zoomTo", scale: 2 });
    if (!zoomed.viewport) throw new Error("expected a viewport");

    const next = canvasReducer(zoomed, {
      type: "setContent",
      size: { width: 1600, height: 1200 },
    });

    expect(next.viewport?.scale).toBeCloseTo(0.5);
    expect(next.viewport?.x).toBeCloseTo(zoomed.viewport.x);
    expect(next.viewport?.y).toBeCloseTo(zoomed.viewport.y);
  });

  it("refits on a reset (a new upload or a new result)", () => {
    const zoomed = canvasReducer(ready(), { type: "zoomTo", scale: 4 });

    const reset = canvasReducer(zoomed, { type: "reset" });

    expect(reset.fitted).toBe(true);
    // The old image's size is dropped, so the next image is fitted on load.
    expect(reset.content).toBeNull();
    expect(reset.viewport).toBeNull();
    const loaded = canvasReducer(reset, {
      type: "setContent",
      size: { width: 1600, height: 1200 },
    });
    expect(loaded.viewport).toEqual(
      fitViewport({ width: 1600, height: 1200 }, CONTAINER),
    );
  });

  it("ignores empty sizes", () => {
    const state = ready();

    expect(
      canvasReducer(state, {
        type: "setContainer",
        size: { width: 0, height: 0 },
      }),
    ).toBe(state);
    expect(
      canvasReducer(state, {
        type: "setContent",
        size: { width: 0, height: 5 },
      }),
    ).toBe(state);
  });
});
