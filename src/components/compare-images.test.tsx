// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { expectNoAxeViolations } from "@/test/axe";
import { CompareImages, formatSize } from "./compare-images";

const ORIGINAL = "/api/photos/p1/image";
const RESTORED = "/api/restorations/r1/image";

function setup() {
  return render(
    <CompareImages originalSrc={ORIGINAL} restoredSrc={RESTORED} />,
  );
}

const slider = () =>
  screen.getByRole("slider", { name: "Compare before and after" });
const restored = () => screen.getByRole("img", { name: "Restored photo" });
const original = () => screen.getByRole("img", { name: "Original photo" });

/** What a mouse drag, a touch drag, or an arrow key does to a range input. */
function moveTo(value: number) {
  fireEvent.change(slider(), { target: { value: String(value) } });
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
    expect(restored().style.clipPath).toBe("inset(0 0 0 50%)");
  });

  it("moves the divider and the restored layer's edge together", () => {
    setup();

    moveTo(30);

    expect(slider()).toHaveValue("30");
    expect(slider()).toHaveAttribute(
      "aria-valuetext",
      "30% original, 70% restored",
    );
    expect(restored().style.clipPath).toBe("inset(0 0 0 30%)");
    expect(screen.getByTestId("compare-divider").style.left).toBe("30%");
  });

  it("shows only the restored photo at 0 and only the original at 100", () => {
    setup();

    moveTo(0);
    expect(restored().style.clipPath).toBe("inset(0 0 0 0%)");
    expect(slider()).toHaveAttribute(
      "aria-valuetext",
      "0% original, 100% restored",
    );

    moveTo(100);
    expect(restored().style.clipPath).toBe("inset(0 0 0 100%)");
    expect(slider()).toHaveAttribute(
      "aria-valuetext",
      "100% original, 0% restored",
    );
  });

  it("puts the keyboard control on the photo and leaves vertical swipes to the page (#59)", () => {
    setup();

    const frame = screen.getByRole("region", { name: "Before and after" });
    // No separate bar under the photo: the range input lives on the divider,
    // where the focus ring shows.
    expect(frame).toContainElement(slider());
    // Vertical swipes on the photo still scroll the page.
    expect(frame).toHaveClass("touch-pan-y");
    expect(frame).not.toHaveClass("touch-none");
  });
});

describe("CompareImages pointer control on the photo (#59)", () => {
  // jsdom has no pointer capture; browsers route a touch drag's moves to the
  // photo with it.
  beforeAll(() => {
    HTMLElement.prototype.setPointerCapture = () => {};
  });
  afterAll(() => {
    Reflect.deleteProperty(HTMLElement.prototype, "setPointerCapture");
  });

  const photo = () => screen.getByRole("region", { name: "Before and after" });

  /** Lays the zoom layer out 200px wide from x = 100, as a browser would. */
  function layOutPhoto() {
    const layer = screen.getByTestId("zoom-layer");
    layer.getBoundingClientRect = () => new DOMRect(100, 0, 200, 150);
  }

  function hover(clientX: number, pointerType = "mouse") {
    fireEvent.pointerMove(photo(), { pointerId: 1, pointerType, clientX });
  }

  function mouse(type: "down" | "up", clientX: number) {
    const fire = type === "down" ? fireEvent.pointerDown : fireEvent.pointerUp;
    fire(photo(), { pointerId: 1, pointerType: "mouse", clientX });
  }

  function touch(
    type: "down" | "move" | "up" | "cancel",
    clientX: number,
    clientY = 50,
  ) {
    const fire = {
      down: fireEvent.pointerDown,
      move: fireEvent.pointerMove,
      up: fireEvent.pointerUp,
      cancel: fireEvent.pointerCancel,
    }[type];
    fire(photo(), { pointerId: 2, pointerType: "touch", clientX, clientY });
  }

  it("moves to where the photo is clicked", () => {
    setup();
    layOutPhoto();

    // 150px into a 200px photo is 75%.
    mouse("down", 250);
    mouse("up", 250);

    expect(slider()).toHaveValue("75");
    expect(restored().style.clipPath).toBe("inset(0 0 0 75%)");
    expect(screen.getByTestId("compare-divider").style.left).toBe("75%");
  });

  it("follows the mouse while the button is held, and not after", () => {
    setup();
    layOutPhoto();

    mouse("down", 200);
    hover(160);
    hover(140);
    mouse("up", 140);
    expect(slider()).toHaveValue("20");

    hover(250);
    expect(slider()).toHaveValue("20");
  });

  it("doesn't move when the mouse only hovers", () => {
    setup();
    layOutPhoto();

    hover(250);

    expect(slider()).toHaveValue("50");
  });

  it("stays between 0 and 100 at the photo's edges", () => {
    setup();
    layOutPhoto();

    mouse("down", 200);
    hover(0);
    expect(slider()).toHaveValue("0");
    hover(900);
    expect(slider()).toHaveValue("100");
    mouse("up", 900);
  });

  it("follows a finger dragged sideways anywhere on the photo", () => {
    setup();
    layOutPhoto();

    touch("down", 140);
    // Putting a finger down alone doesn't move it: it may be a scroll.
    expect(slider()).toHaveValue("50");
    touch("move", 160);
    touch("move", 250);
    touch("up", 250);

    expect(slider()).toHaveValue("75");
  });

  it("ignores a finger that hovers or moves after it lifts", () => {
    setup();
    layOutPhoto();

    // A touch move with no finger down (and no mouse) changes nothing.
    hover(250, "touch");
    expect(slider()).toHaveValue("50");

    touch("down", 140);
    touch("move", 160);
    touch("up", 160);
    touch("move", 250);
    expect(slider()).toHaveValue("30");
  });

  it("places the divider where the photo is tapped", () => {
    setup();
    layOutPhoto();

    touch("down", 150);
    touch("up", 150);

    expect(slider()).toHaveValue("25");
  });

  it("leaves the divider alone when a finger moves up or down", () => {
    setup();
    layOutPhoto();

    // The browser sends a few moves (and may send pointerup) before it takes
    // the swipe for scrolling.
    touch("down", 150, 120);
    touch("move", 151, 110);
    touch("move", 152, 90);
    touch("up", 152, 40);

    expect(slider()).toHaveValue("50");
  });

  it("leaves the divider alone when the browser takes the touch for scrolling", () => {
    setup();
    layOutPhoto();

    touch("down", 150);
    touch("cancel", 150);
    touch("move", 250);

    expect(slider()).toHaveValue("50");
  });
});

describe("CompareImages side-by-side view", () => {
  const viewButton = (name: string) =>
    within(screen.getByRole("group", { name: "Comparison view" })).getByRole(
      "button",
      { name },
    );

  it("starts in slider view and switches to before and after columns", async () => {
    const user = userEvent.setup();
    setup();

    expect(viewButton("Slider")).toHaveAttribute("aria-pressed", "true");
    expect(viewButton("Side by side")).toHaveAttribute("aria-pressed", "false");

    await user.click(viewButton("Side by side"));

    expect(viewButton("Side by side")).toHaveAttribute("aria-pressed", "true");
    expect(viewButton("Slider")).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByRole("slider")).not.toBeInTheDocument();
    const before = screen.getByRole("figure", { name: "Before" });
    const after = screen.getByRole("figure", { name: "After" });
    expect(within(before).getByRole("img")).toHaveAttribute("src", ORIGINAL);
    expect(within(after).getByRole("img")).toHaveAttribute("src", RESTORED);
    // Side by side, the restored photo is shown whole, not clipped.
    expect(within(after).getByRole("img").style.clipPath).toBe("");
  });

  it("keeps the divider where it was after switching views and back", async () => {
    const user = userEvent.setup();
    setup();
    moveTo(30);

    await user.click(viewButton("Side by side"));
    await user.click(viewButton("Slider"));

    expect(slider()).toHaveValue("30");
    expect(restored().style.clipPath).toBe("inset(0 0 0 30%)");
  });
});

describe("CompareImages zoom", () => {
  const zoomIn = () => screen.getByRole("button", { name: "Zoom in" });
  const zoomOut = () => screen.getByRole("button", { name: "Zoom out" });
  const level = () => screen.getByTestId("zoom-level");
  const layers = () => screen.getAllByTestId("zoom-layer");

  it("steps through 1×, 2×, and 4×, and disables each button at its end", async () => {
    const user = userEvent.setup();
    setup();

    expect(level()).toHaveTextContent("1×");
    expect(zoomOut()).toBeDisabled();
    expect(zoomIn()).toBeEnabled();

    await user.click(zoomIn());
    expect(level()).toHaveTextContent("2×");
    expect(zoomOut()).toBeEnabled();

    await user.click(zoomIn());
    expect(level()).toHaveTextContent("4×");
    expect(zoomIn()).toBeDisabled();

    await user.click(zoomOut());
    expect(level()).toHaveTextContent("2×");
  });

  it("enlarges both photos together in slider view", async () => {
    const user = userEvent.setup();
    setup();

    await user.click(zoomIn());

    expect(layers()).toHaveLength(1);
    expect(layers()[0].style.width).toBe("200%");
    expect(layers()[0]).toContainElement(original());
    expect(layers()[0]).toContainElement(restored());
  });

  it("enlarges both columns in side-by-side view and keeps the zoom across views", async () => {
    const user = userEvent.setup();
    setup();
    await user.click(zoomIn());
    await user.click(zoomIn());

    await user.click(screen.getByRole("button", { name: "Side by side" }));

    expect(level()).toHaveTextContent("4×");
    expect(layers()).toHaveLength(2);
    for (const layer of layers()) expect(layer.style.width).toBe("400%");
  });

  it("makes a zoomed photo frame focusable so the keyboard can pan it", async () => {
    const user = userEvent.setup();
    setup();
    const frame = () =>
      screen.getByRole("region", { name: "Before and after" });

    expect(frame()).not.toHaveAttribute("tabindex");
    await user.click(zoomIn());

    expect(frame()).toHaveAttribute("tabindex", "0");
    expect(frame()).toHaveClass("overflow-auto");
  });
});

describe("CompareImages resolution", () => {
  /** jsdom never decodes images, so set the natural size and fire load. */
  function load(img: HTMLElement, width: number, height: number) {
    Object.defineProperty(img, "naturalWidth", { value: width });
    Object.defineProperty(img, "naturalHeight", { value: height });
    fireEvent.load(img);
  }
  const sizeOf = (side: "original" | "restored") =>
    screen.getByTestId(`${side}-size`);

  it("shows nothing until a photo has loaded", () => {
    setup();

    expect(screen.queryByTestId("original-size")).not.toBeInTheDocument();
    expect(screen.queryByTestId("restored-size")).not.toBeInTheDocument();
  });

  it("shows each photo's pixel size under Before and After in slider view", () => {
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

  it("names each size for screen readers even though the captions are hidden", () => {
    setup();

    load(original(), 640, 480);

    expect(sizeOf("original")).toHaveTextContent("Original size: 640 × 480 px");
    expect(sizeOf("original").closest("[aria-hidden='true']")).toBeNull();
  });

  it("keeps the sizes in side-by-side view, outside each figure's name", async () => {
    const user = userEvent.setup();
    setup();
    load(original(), 640, 480);
    load(restored(), 1280, 960);

    await user.click(screen.getByRole("button", { name: "Side by side" }));

    const before = screen.getByRole("figure", { name: "Before" });
    const after = screen.getByRole("figure", { name: "After" });
    expect(within(before).getByTestId("original-size")).toHaveTextContent(
      "640 × 480 px",
    );
    expect(within(after).getByTestId("restored-size")).toHaveTextContent(
      "1280 × 960 px (2× larger)",
    );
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
      setup();
      expect(sizeOf("original")).toHaveTextContent("800 × 600 px");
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
  it("has no violations in slider view", async () => {
    const { container } = setup();

    await expectNoAxeViolations(container);
  });

  it("has no violations in slider view when zoomed", async () => {
    const user = userEvent.setup();
    const { container } = setup();
    await user.click(screen.getByRole("button", { name: "Zoom in" }));

    await expectNoAxeViolations(container);
  });

  it("has no violations in side-by-side view, zoomed or not", async () => {
    const user = userEvent.setup();
    const { container } = setup();
    await user.click(screen.getByRole("button", { name: "Side by side" }));
    await expectNoAxeViolations(container);

    await user.click(screen.getByRole("button", { name: "Zoom in" }));
    await expectNoAxeViolations(container);
  });
});
