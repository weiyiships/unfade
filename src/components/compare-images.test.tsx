// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { expectNoAxeViolations } from "@/test/axe";
import { CompareImages } from "./compare-images";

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

  it("keeps the slider outside the photo so touch drags there still scroll and pan", () => {
    setup();

    const frame = screen.getByRole("region", { name: "Before and after" });
    expect(frame).not.toContainElement(slider());
    // Vertical swipes on the slider itself still scroll the page.
    expect(slider()).toHaveClass("touch-pan-y");
    expect(slider()).toHaveClass("min-h-11");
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
