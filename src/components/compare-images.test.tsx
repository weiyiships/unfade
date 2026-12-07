// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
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
