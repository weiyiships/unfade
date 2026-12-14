// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "@/test/axe";
import { useImageViewport } from "@/components/workspace/use-image-viewport";
import { ZoomControls } from "@/components/workspace/zoom-controls";
import { CompareImages, formatSize } from "./compare-images";

const ORIGINAL = "/api/photos/p1/image";
const RESTORED = "/api/restorations/r1/image";

/** Every canvas is laid out 800 × 400 at the page's top-left corner. */
const CANVAS = { width: 800, height: 400 };

function isCanvas(el: Element) {
  return el instanceof HTMLElement && el.dataset.slot === "image-canvas";
}

const originalRect = HTMLElement.prototype.getBoundingClientRect;
beforeAll(() => {
  // jsdom has no layout and no pointer capture.
  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    configurable: true,
    get(this: HTMLElement) {
      return isCanvas(this) ? CANVAS.width : 0;
    },
  });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", {
    configurable: true,
    get(this: HTMLElement) {
      return isCanvas(this) ? CANVAS.height : 0;
    },
  });
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    return isCanvas(this)
      ? new DOMRect(0, 0, CANVAS.width, CANVAS.height)
      : originalRect.call(this);
  };
  HTMLElement.prototype.setPointerCapture = () => {};
  HTMLElement.prototype.hasPointerCapture = () => false;
  HTMLElement.prototype.releasePointerCapture = () => {};
});
afterAll(() => {
  for (const key of [
    "clientWidth",
    "clientHeight",
    "setPointerCapture",
    "hasPointerCapture",
    "releasePointerCapture",
  ]) {
    Reflect.deleteProperty(HTMLElement.prototype, key);
  }
  HTMLElement.prototype.getBoundingClientRect = originalRect;
});

function setup(restoredSrc: string | null = RESTORED) {
  return render(
    <CompareImages originalSrc={ORIGINAL} restoredSrc={restoredSrc} />,
  );
}

const slider = () =>
  screen.getByRole("slider", { name: "Compare before and after" });
const restored = () => screen.getByRole("img", { name: "Restored photo" });
const original = () => screen.getByRole("img", { name: "Original photo" });
const level = () => screen.getByTestId("zoom-level");
const zoomIn = () => screen.getByRole("button", { name: "Zoom in" });
const zoomOut = () => screen.getByRole("button", { name: "Zoom out" });
const canvases = () =>
  screen
    .getAllByRole("region")
    .filter((el) => el.dataset.slot === "image-canvas");
const boxes = () => screen.getAllByTestId("canvas-transform");
const viewButton = (name: string) =>
  within(screen.getByRole("radiogroup", { name: "Comparison view" })).getByRole(
    "radio",
    { name },
  );

/** What a mouse drag, a touch drag, or an arrow key does to a range input. */
function moveTo(value: number) {
  fireEvent.change(slider(), { target: { value: String(value) } });
}

/** jsdom never decodes images, so set the natural size and fire load. */
function load(img: HTMLElement, width: number, height: number) {
  Object.defineProperty(img, "naturalWidth", {
    configurable: true,
    value: width,
  });
  Object.defineProperty(img, "naturalHeight", {
    configurable: true,
    value: height,
  });
  fireEvent.load(img);
}

/** Loads a 400 × 300 original and its 4× (1600 × 1200) result. */
function loadBoth() {
  load(original(), 400, 300);
  load(restored(), 1600, 1200);
}

/** The shared transform of one drawn image. */
function transformOf(box: HTMLElement) {
  const match =
    /^translate\((-?[\d.e-]+)px, (-?[\d.e-]+)px\) scale\(([\d.e-]+)\)$/.exec(
      box.style.transform,
    );
  if (!match) throw new Error(`no transform: "${box.style.transform}"`);
  return { x: Number(match[1]), y: Number(match[2]), scale: Number(match[3]) };
}

/** Every drawn image has the same box and transform; returns it. */
function sharedTransform() {
  const all = boxes().map((box) => ({
    width: box.style.width,
    height: box.style.height,
    transform: box.style.transform,
  }));
  for (const other of all) expect(other).toEqual(all[0]);
  return transformOf(boxes()[0]);
}

function pointer(
  type: "down" | "move" | "up" | "cancel",
  target: Element,
  { id = 1, x = 0, y = 0, pointerType = "mouse" } = {},
) {
  const fire = {
    down: fireEvent.pointerDown,
    move: fireEvent.pointerMove,
    up: fireEvent.pointerUp,
    cancel: fireEvent.pointerCancel,
  }[type];
  fire(target, { pointerId: id, pointerType, clientX: x, clientY: y });
}

describe("CompareImages slider", () => {
  it("shows the original and the restored photo from their owner-checked routes", () => {
    setup();

    expect(original()).toHaveAttribute("src", ORIGINAL);
    expect(restored()).toHaveAttribute("src", RESTORED);
  });

  it("starts with the divider in the middle and says what each side shows", () => {
    setup();

    expect(slider()).toHaveAttribute("type", "range");
    expect(slider()).toHaveValue("50");
    expect(slider()).toHaveAttribute("min", "0");
    expect(slider()).toHaveAttribute("max", "100");
    expect(slider()).toHaveAttribute(
      "aria-valuetext",
      "50% original, 50% restored",
    );
    expect(screen.getByTestId("restored-layer").style.clipPath).toBe(
      "inset(0 0 0 50%)",
    );
  });

  it("moves the divider and the restored layer's edge together", () => {
    setup();

    moveTo(30);

    expect(slider()).toHaveValue("30");
    expect(slider()).toHaveAttribute(
      "aria-valuetext",
      "30% original, 70% restored",
    );
    expect(screen.getByTestId("restored-layer").style.clipPath).toBe(
      "inset(0 0 0 30%)",
    );
    expect(screen.getByTestId("compare-divider").style.left).toBe("30%");
  });

  it("keeps the keyboard control on the divider, inside the canvas", () => {
    setup();

    const canvas = screen.getByRole("region", { name: "Before and after" });
    expect(canvas).toContainElement(slider());
    expect(canvas).toContainElement(screen.getByTestId("compare-divider"));
  });

  it("labels each side with a badge, hidden once that side is covered", () => {
    setup();

    expect(screen.getByTestId("before-badge")).toHaveTextContent("Before");
    expect(screen.getByTestId("after-badge")).toHaveTextContent("After");

    moveTo(0);
    expect(screen.queryByTestId("before-badge")).not.toBeInTheDocument();
    expect(screen.getByTestId("after-badge")).toBeInTheDocument();

    moveTo(100);
    expect(screen.getByTestId("before-badge")).toBeInTheDocument();
    expect(screen.queryByTestId("after-badge")).not.toBeInTheDocument();
  });
});

describe("CompareImages canvas", () => {
  it("never scrolls: the canvas hides overflow and owns touch gestures", () => {
    const { container } = setup();

    for (const canvas of canvases()) {
      expect(canvas).toHaveClass("overflow-hidden", "touch-none");
    }
    expect(
      container.querySelector(
        "[class*='overflow-auto'], [class*='overflow-scroll']",
      ),
    ).toBeNull();
  });

  it("fits a new photo to view once it loads, and says the real zoom", () => {
    setup();
    expect(level()).toHaveTextContent("–");

    loadBoth();

    // 1600 × 1200 in 800 × 400: the height limits it to 1/3, centered.
    const t = sharedTransform();
    expect(t.scale).toBeCloseTo(1 / 3);
    expect(t.x).toBeCloseTo((800 - 1600 / 3) / 2);
    expect(t.y).toBeCloseTo(0);
    expect(level()).toHaveTextContent("33%");
  });

  it("lines up a 4× result with its original: both drawn into one box", () => {
    setup();

    loadBoth();

    for (const box of boxes()) {
      expect(box.style.width).toBe("1600px");
      expect(box.style.height).toBe("1200px");
    }
    sharedTransform();
  });

  it("zooms at the cursor with the wheel, keeping that point still", async () => {
    const user = userEvent.setup();
    setup();
    loadBoth();
    // Zoomed past fit, so no edge clamping moves the image.
    await user.click(zoomIn());
    await user.click(zoomIn());
    const before = sharedTransform();
    const cursor = { x: 300, y: 100 };
    const imageX = (cursor.x - before.x) / before.scale;
    const imageY = (cursor.y - before.y) / before.scale;

    fireEvent.wheel(canvases()[0], {
      deltaY: -100,
      clientX: cursor.x,
      clientY: cursor.y,
    });

    const after = sharedTransform();
    expect(after.scale).toBeGreaterThan(before.scale);
    expect(cursor.x - imageX * after.scale).toBeCloseTo(after.x);
    expect(cursor.y - imageY * after.scale).toBeCloseTo(after.y);
  });

  it("zooms with a trackpad pinch (a ctrlKey wheel)", () => {
    setup();
    loadBoth();
    const before = sharedTransform();

    fireEvent.wheel(canvases()[0], {
      deltaY: 20,
      ctrlKey: true,
      clientX: 400,
      clientY: 200,
    });

    expect(sharedTransform().scale).toBeLessThan(before.scale);
  });

  it("pans both photos together on a drag, and leaves the divider alone", async () => {
    const user = userEvent.setup();
    setup();
    loadBoth();
    await user.click(zoomIn());
    await user.click(zoomIn());
    const before = sharedTransform();
    const canvas = canvases()[0];

    pointer("down", canvas, { x: 600, y: 200 });
    pointer("move", canvas, { x: 560, y: 180 });
    pointer("move", canvas, { x: 550, y: 170 });
    pointer("up", canvas, { x: 550, y: 170 });

    const after = sharedTransform();
    expect(after.scale).toBe(before.scale);
    expect(after.x).toBeCloseTo(before.x - 50);
    expect(after.y).toBeCloseTo(before.y - 30);
    expect(slider()).toHaveValue("50");

    // Moves after release do nothing.
    pointer("move", canvas, { x: 100, y: 100 });
    expect(sharedTransform()).toEqual(after);
  });

  it("ignores a right-button drag", async () => {
    const user = userEvent.setup();
    setup();
    loadBoth();
    await user.click(zoomIn());
    const before = sharedTransform();
    const canvas = canvases()[0];

    fireEvent.pointerDown(canvas, {
      pointerId: 1,
      pointerType: "mouse",
      button: 2,
      clientX: 400,
      clientY: 200,
    });
    pointer("move", canvas, { x: 300, y: 100 });

    expect(sharedTransform()).toEqual(before);
  });

  it("zooms and pans with a two-finger pinch", () => {
    setup();
    loadBoth();
    const before = sharedTransform();
    const canvas = canvases()[0];
    const touch = { pointerType: "touch" };

    pointer("down", canvas, { id: 1, x: 300, y: 200, ...touch });
    pointer("down", canvas, { id: 2, x: 500, y: 200, ...touch });
    pointer("move", canvas, { id: 2, x: 700, y: 200, ...touch });

    // The fingers went from 200px apart to 400px.
    expect(sharedTransform().scale).toBeCloseTo(before.scale * 2);

    // Lifting one finger leaves a one-finger pan.
    pointer("up", canvas, { id: 1, x: 300, y: 200, ...touch });
    const pinched = sharedTransform();
    pointer("move", canvas, { id: 2, x: 690, y: 190, ...touch });
    expect(sharedTransform().x).toBeCloseTo(pinched.x - 10);
    pointer("cancel", canvas, { id: 2, ...touch });
  });

  it("moves the divider by dragging its line, without panning", async () => {
    const user = userEvent.setup();
    setup();
    loadBoth();
    await user.click(zoomIn());
    await user.click(zoomIn());
    const before = sharedTransform();
    const divider = screen.getByTestId("compare-divider");

    // Grabbed 4px right of the line (at 400px), dragged to 200px: 25%.
    pointer("down", divider, { x: 404, y: 100 });
    pointer("move", divider, { x: 204, y: 120 });
    expect(slider()).toHaveValue("25");
    pointer("move", divider, { x: 5000, y: 120 });
    expect(slider()).toHaveValue("100");
    pointer("move", divider, { x: -5000, y: 120 });
    expect(slider()).toHaveValue("0");
    pointer("up", divider, { x: -5000, y: 120 });

    expect(sharedTransform()).toEqual(before);
    // After release, moves don't drag it.
    pointer("move", divider, { x: 600, y: 120 });
    expect(slider()).toHaveValue("0");
  });

  it("refits when a new result arrives, but not on an unrelated re-render", async () => {
    const user = userEvent.setup();
    const { rerender } = setup();
    loadBoth();
    await user.click(zoomIn());
    const zoomed = sharedTransform();

    rerender(<CompareImages originalSrc={ORIGINAL} restoredSrc={RESTORED} />);
    expect(sharedTransform()).toEqual(zoomed);

    rerender(
      <CompareImages
        originalSrc={ORIGINAL}
        restoredSrc="/api/restorations/r2/image"
      />,
    );
    load(restored(), 800, 600);

    expect(level()).toHaveTextContent("67%");
  });
});

describe("CompareImages zoom controls", () => {
  it("steps zoom in and out, and labels it as zoom, not upscaling", async () => {
    const user = userEvent.setup();
    setup();
    loadBoth();

    await user.click(zoomIn());
    expect(level()).toHaveTextContent("50%");
    await user.click(zoomOut());
    expect(level()).toHaveTextContent("25%");

    const zoom = screen.getByRole("group", { name: "Zoom" });
    expect(zoom).not.toHaveTextContent(/upscale|×/i);
    expect(
      within(zoom).getByRole("button", { name: /^Zoom 25%/ }),
    ).toBeInTheDocument();
  });

  it("disables zoom buttons until a photo has loaded, and at the limits", async () => {
    const user = userEvent.setup();
    setup();
    expect(zoomIn()).toBeDisabled();
    expect(zoomOut()).toBeDisabled();

    loadBoth();
    expect(zoomIn()).toBeEnabled();
    for (let i = 0; i < 20; i++) {
      if (zoomIn().hasAttribute("disabled")) break;
      await user.click(zoomIn());
    }
    expect(level()).toHaveTextContent("800%");
    expect(zoomIn()).toBeDisabled();
  });

  it("offers Fit to view, Actual size, 200%, and 400%", async () => {
    const user = userEvent.setup();
    setup();
    loadBoth();

    const presets = () => screen.getByRole("button", { name: /^Zoom \d/ });
    await user.click(presets());
    await user.click(
      await screen.findByRole("menuitem", { name: "Actual size (100%)" }),
    );
    expect(level()).toHaveTextContent("100%");

    await user.click(presets());
    await user.click(await screen.findByRole("menuitem", { name: "400%" }));
    expect(level()).toHaveTextContent("400%");

    await user.click(presets());
    await user.click(await screen.findByRole("menuitem", { name: "200%" }));
    expect(level()).toHaveTextContent("200%");

    await user.click(presets());
    await user.click(
      await screen.findByRole("menuitem", { name: "Fit to view" }),
    );
    expect(level()).toHaveTextContent("33%");
  });
});

describe("CompareImages fullscreen", () => {
  it("falls back to a fixed full-window view without the Fullscreen API, and Escape exits", async () => {
    const user = userEvent.setup();
    setup();
    const stage = screen.getByTestId("compare-stage");

    await user.click(screen.getByRole("button", { name: "Fullscreen" }));
    expect(stage).toHaveClass("fixed", "inset-0");
    expect(
      screen.getByRole("button", { name: "Exit fullscreen" }),
    ).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(stage).not.toHaveClass("fixed");

    await user.click(screen.getByRole("button", { name: "Fullscreen" }));
    await user.click(screen.getByRole("button", { name: "Exit fullscreen" }));
    expect(stage).not.toHaveClass("fixed");
  });

  it("uses the Fullscreen API on the canvas container when available", async () => {
    const user = userEvent.setup();
    let fullscreenElement: Element | null = null;
    const request = vi.fn((element: Element) => {
      fullscreenElement = element;
      document.dispatchEvent(new Event("fullscreenchange"));
      return Promise.resolve();
    });
    const exit = vi.fn(() => {
      fullscreenElement = null;
      document.dispatchEvent(new Event("fullscreenchange"));
      return Promise.resolve();
    });
    Object.defineProperty(document, "fullscreenEnabled", {
      configurable: true,
      value: true,
    });
    Object.defineProperty(document, "fullscreenElement", {
      configurable: true,
      get: () => fullscreenElement,
    });
    Object.defineProperty(document, "exitFullscreen", {
      configurable: true,
      value: exit,
    });
    HTMLElement.prototype.requestFullscreen = function (this: HTMLElement) {
      return request(this);
    };
    try {
      setup();

      await user.click(screen.getByRole("button", { name: "Fullscreen" }));
      expect(request).toHaveBeenCalledTimes(1);
      expect(fullscreenElement).toBe(screen.getByTestId("compare-stage"));
      expect(screen.getByTestId("compare-stage")).not.toHaveClass("fixed");

      await user.click(screen.getByRole("button", { name: "Exit fullscreen" }));
      expect(exit).toHaveBeenCalledTimes(1);
      expect(
        screen.getByRole("button", { name: "Fullscreen" }),
      ).toBeInTheDocument();
    } finally {
      for (const key of [
        "fullscreenEnabled",
        "fullscreenElement",
        "exitFullscreen",
      ]) {
        Reflect.deleteProperty(document, key);
      }
      Reflect.deleteProperty(HTMLElement.prototype, "requestFullscreen");
    }
  });

  it("falls back when the browser refuses fullscreen", async () => {
    const user = userEvent.setup();
    Object.defineProperty(document, "fullscreenEnabled", {
      configurable: true,
      value: true,
    });
    HTMLElement.prototype.requestFullscreen = () =>
      Promise.reject(new Error("denied"));
    try {
      setup();
      await user.click(screen.getByRole("button", { name: "Fullscreen" }));
      await act(async () => {});
      expect(screen.getByTestId("compare-stage")).toHaveClass("fixed");
    } finally {
      Reflect.deleteProperty(document, "fullscreenEnabled");
      Reflect.deleteProperty(HTMLElement.prototype, "requestFullscreen");
    }
  });
});

describe("CompareImages views", () => {
  it("starts in slider view and switches to before and after panes", async () => {
    const user = userEvent.setup();
    setup();

    expect(viewButton("Slider")).toHaveAttribute("aria-checked", "true");
    expect(viewButton("Side by side")).toHaveAttribute("aria-checked", "false");

    await user.click(viewButton("Side by side"));

    expect(viewButton("Side by side")).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByRole("slider")).not.toBeInTheDocument();
    const before = screen.getByRole("figure", { name: "Before" });
    const after = screen.getByRole("figure", { name: "After" });
    expect(within(before).getByRole("img")).toHaveAttribute("src", ORIGINAL);
    expect(within(after).getByRole("img")).toHaveAttribute("src", RESTORED);
    expect(canvases()).toHaveLength(2);
  });

  it("shows only the original or only the restored photo", async () => {
    const user = userEvent.setup();
    setup();

    await user.click(viewButton("Original only"));
    expect(original()).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "Restored photo" })).toBeNull();
    expect(screen.getByRole("figure", { name: "Before" })).toBeInTheDocument();

    await user.click(viewButton("Restored only"));
    expect(restored()).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "Original photo" })).toBeNull();
    expect(screen.getByRole("figure", { name: "After" })).toBeInTheDocument();
  });

  it("keeps the view on when its button is pressed again", async () => {
    const user = userEvent.setup();
    setup();

    await user.click(viewButton("Slider"));

    expect(viewButton("Slider")).toHaveAttribute("aria-checked", "true");
  });

  it("keeps zoom, pan, and the divider across every view", async () => {
    const user = userEvent.setup();
    setup();
    loadBoth();
    moveTo(30);
    await user.click(zoomIn());
    await user.click(zoomIn());
    const canvas = canvases()[0];
    pointer("down", canvas, { x: 400, y: 200 });
    pointer("move", canvas, { x: 380, y: 210 });
    pointer("up", canvas, { x: 380, y: 210 });
    const kept = sharedTransform();

    for (const view of [
      "Side by side",
      "Original only",
      "Restored only",
      "Slider",
    ]) {
      await user.click(viewButton(view));
      expect(sharedTransform()).toEqual(kept);
    }
    expect(slider()).toHaveValue("30");
  });

  it("pans both side-by-side panes together from either one", async () => {
    const user = userEvent.setup();
    setup();
    loadBoth();
    await user.click(zoomIn());
    await user.click(zoomIn());
    await user.click(viewButton("Side by side"));
    const before = sharedTransform();

    const right = canvases()[1];
    pointer("down", right, { x: 400, y: 200 });
    pointer("move", right, { x: 420, y: 200 });
    pointer("up", right, { x: 420, y: 200 });

    expect(boxes()).toHaveLength(2);
    expect(sharedTransform().x).toBeCloseTo(before.x + 20);
  });
});

describe("CompareImages before a result exists", () => {
  it("shows the original alone on the same canvas, with zoom but no views", () => {
    setup(null);

    expect(original()).toHaveAttribute("src", ORIGINAL);
    expect(screen.queryByRole("img", { name: "Restored photo" })).toBeNull();
    expect(screen.queryByRole("slider")).toBeNull();
    expect(screen.queryByRole("radiogroup")).toBeNull();

    load(original(), 400, 300);
    expect(level()).toHaveTextContent("133%");
    expect(boxes()[0].style.width).toBe("400px");
  });
});

describe("CompareImages driven from outside", () => {
  function Toolbar() {
    const viewport = useImageViewport();
    return (
      <>
        <div role="toolbar" aria-label="Workspace">
          <ZoomControls viewport={viewport} />
        </div>
        <CompareImages
          originalSrc={ORIGINAL}
          restoredSrc={RESTORED}
          viewport={viewport}
          mode="side-by-side"
          controls={false}
        />
      </>
    );
  }

  it("uses a shared viewport and mode, with its own controls hidden", async () => {
    const user = userEvent.setup();
    render(<Toolbar />);
    loadBoth();

    expect(screen.getAllByRole("group", { name: "Zoom" })).toHaveLength(1);
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(canvases()).toHaveLength(2);

    await user.click(
      within(screen.getByRole("toolbar")).getByRole("button", {
        name: "Zoom in",
      }),
    );
    expect(sharedTransform().scale).toBe(0.5);
  });
});

describe("CompareImages resolution", () => {
  const sizeOf = (side: "original" | "restored") =>
    screen.getByTestId(`${side}-size`);

  it("shows nothing until a photo has loaded", () => {
    setup();

    expect(screen.queryByTestId("original-size")).not.toBeInTheDocument();
    expect(screen.queryByTestId("restored-size")).not.toBeInTheDocument();
  });

  it("shows each photo's pixel size", () => {
    setup();

    load(original(), 640, 480);
    load(restored(), 2560, 1920);

    expect(sizeOf("original")).toHaveTextContent("640 × 480 px");
    expect(sizeOf("restored")).toHaveTextContent("2560 × 1920 px");
  });

  it("says how much larger the restored photo is, so upscaling is visible", () => {
    setup();

    load(original(), 640, 480);
    load(restored(), 1280, 960);

    expect(sizeOf("restored")).toHaveTextContent("1280 × 960 px (2× larger)");
  });

  it("shows no scale when the restored photo is the same size", () => {
    setup();

    load(original(), 640, 480);
    load(restored(), 640, 480);

    expect(sizeOf("restored")).toHaveTextContent(
      /^Restored size: 640 × 480 px$/,
    );
  });

  it("never rounds a large shrink down to 0×", () => {
    expect(
      formatSize({ width: 1, height: 1 }, { width: 640, height: 480 }),
    ).toBe("1 × 1 px (0.0016× smaller)");
    expect(
      formatSize({ width: 1920, height: 1440 }, { width: 640, height: 480 }),
    ).toBe("1920 × 1440 px (3× larger)");
    expect(
      formatSize({ width: 1000, height: 1000 }, { width: 3000, height: 3000 }),
    ).toBe("1000 × 1000 px (0.33× smaller)");
  });

  it("names each size for screen readers", () => {
    setup();

    load(original(), 640, 480);

    expect(sizeOf("original")).toHaveTextContent("Original size: 640 × 480 px");
    expect(sizeOf("original").closest("[aria-hidden='true']")).toBeNull();
  });

  it("keeps the sizes in side-by-side view", async () => {
    const user = userEvent.setup();
    setup();
    load(original(), 640, 480);
    load(restored(), 1280, 960);

    await user.click(viewButton("Side by side"));

    expect(sizeOf("original")).toHaveTextContent("640 × 480 px");
    expect(sizeOf("restored")).toHaveTextContent("1280 × 960 px (2× larger)");
  });

  it("reads the size of a photo that loaded before React attached", () => {
    Object.defineProperty(HTMLImageElement.prototype, "complete", {
      configurable: true,
      get() {
        return true;
      },
    });
    Object.defineProperty(HTMLImageElement.prototype, "naturalWidth", {
      configurable: true,
      get() {
        return 800;
      },
    });
    Object.defineProperty(HTMLImageElement.prototype, "naturalHeight", {
      configurable: true,
      get() {
        return 600;
      },
    });
    try {
      setup(null);
      expect(sizeOf("original")).toHaveTextContent("800 × 600 px");
      // And the canvas fits it, though no load event fired.
      expect(level()).toHaveTextContent("67%");
    } finally {
      for (const key of ["complete", "naturalWidth", "naturalHeight"]) {
        delete (
          HTMLImageElement.prototype as unknown as Record<string, unknown>
        )[key];
      }
    }
  });
});

describe("CompareImages accessibility (axe, jsdom)", () => {
  it("has no violations in slider view, zoomed or not", async () => {
    const user = userEvent.setup();
    const { container } = setup();
    loadBoth();
    await expectNoAxeViolations(container);

    await user.click(zoomIn());
    await expectNoAxeViolations(container);
  });

  it("has no violations in the other views", async () => {
    const user = userEvent.setup();
    const { container } = setup();
    loadBoth();
    for (const view of ["Side by side", "Original only", "Restored only"]) {
      await user.click(viewButton(view));
      await expectNoAxeViolations(container);
    }
  });

  it("has no violations before a result exists", async () => {
    const { container } = setup(null);

    await expectNoAxeViolations(container);
  });
});
