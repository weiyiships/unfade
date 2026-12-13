// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { expectNoAxeViolations } from "@/test/axe";
import { installMatchMedia } from "@/test/match-media";
import {
  AutoCompare,
  RELEASE_EVENT,
  RESUME_DELAY_MS,
  RETURN_MS,
} from "./auto-compare";

const TILE = { left: 100, width: 400, height: 225 };
const BEFORE = { src: "/before.webp", width: 800, height: 450 };
const AFTER = { src: "/after.webp", width: 800, height: 450 };

const originalRect = HTMLElement.prototype.getBoundingClientRect;
beforeAll(() => {
  // jsdom has no layout and no pointer capture.
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    return this.dataset.slot === "auto-compare"
      ? new DOMRect(TILE.left, 0, TILE.width, TILE.height)
      : originalRect.call(this);
  };
  HTMLElement.prototype.setPointerCapture = () => {};
  HTMLElement.prototype.hasPointerCapture = () => false;
  HTMLElement.prototype.releasePointerCapture = () => {};
});
afterAll(() => {
  for (const key of [
    "setPointerCapture",
    "hasPointerCapture",
    "releasePointerCapture",
  ]) {
    Reflect.deleteProperty(HTMLElement.prototype, key);
  }
  HTMLElement.prototype.getBoundingClientRect = originalRect;
});

let motion: ReturnType<typeof installMatchMedia>;
beforeEach(() => {
  vi.useFakeTimers();
  // Matches means "prefers reduced motion".
  motion = installMatchMedia(false);
});
afterEach(() => {
  vi.useRealTimers();
});

function setup() {
  render(
    <AutoCompare
      before={BEFORE}
      after={AFTER}
      beforeAlt="Before: a torn portrait"
      afterAlt="After: the same portrait, repaired"
      label="Repair damage"
      sizes="50vw"
    />,
  );
  const tile = screen.getByTestId("auto-compare");
  const slider = screen.getByRole("slider", {
    name: "Compare before and after: Repair damage",
  });
  return { tile, slider };
}

const pos = (tile: HTMLElement) => tile.style.getPropertyValue("--pos");

describe("AutoCompare", () => {
  it("stacks the original under the restored photo and rests until its turn", () => {
    const { tile, slider } = setup();
    const [before, after] = screen.getAllByRole("img");
    expect(before).toHaveAccessibleName("Before: a torn portrait");
    expect(after).toHaveAccessibleName("After: the same portrait, repaired");
    expect(tile).toHaveAttribute("data-mode", "auto");
    expect(tile).not.toHaveAttribute("data-playing");
    expect(slider).toHaveValue("50");
  });

  it("pauses autoplay while the pointer is over the tile", () => {
    const { tile } = setup();
    fireEvent.pointerEnter(tile, { pointerType: "mouse" });
    expect(tile).toHaveAttribute("data-paused");
    fireEvent.pointerLeave(tile, { pointerType: "mouse" });
    expect(tile).not.toHaveAttribute("data-paused");
    // Hovering alone never left autoplay, so there is nothing to return from.
    act(() => vi.advanceTimersByTime(RESUME_DELAY_MS + RETURN_MS));
    expect(tile).toHaveAttribute("data-mode", "auto");
  });

  it("follows a mouse drag, then eases back to autoplay after it leaves", () => {
    const { tile, slider } = setup();
    fireEvent.pointerEnter(tile, { pointerType: "mouse" });
    fireEvent.pointerDown(tile, {
      pointerId: 1,
      pointerType: "mouse",
      button: 0,
      clientX: TILE.left + 100,
    });
    expect(tile).toHaveAttribute("data-mode", "manual");
    expect(pos(tile)).toBe("25%");
    fireEvent.pointerMove(tile, {
      pointerId: 1,
      pointerType: "mouse",
      clientX: TILE.left + 300,
    });
    expect(pos(tile)).toBe("75%");
    expect(slider).toHaveValue("75");
    // Past the edge clamps.
    fireEvent.pointerMove(tile, {
      pointerId: 1,
      pointerType: "mouse",
      clientX: TILE.left + 999,
    });
    expect(pos(tile)).toBe("100%");
    fireEvent.pointerUp(tile, { pointerId: 1, pointerType: "mouse" });
    // Still hovered: stays where the user left it.
    act(() => vi.advanceTimersByTime(RESUME_DELAY_MS * 3));
    expect(tile).toHaveAttribute("data-mode", "manual");

    fireEvent.pointerLeave(tile, { pointerType: "mouse" });
    act(() => vi.advanceTimersByTime(RESUME_DELAY_MS));
    expect(tile).toHaveAttribute("data-mode", "returning");
    expect(pos(tile)).toBe("0%");
    act(() => vi.advanceTimersByTime(RETURN_MS));
    expect(tile).toHaveAttribute("data-mode", "auto");
  });

  it("lets a touch scroll the page until it moves sideways", () => {
    const { tile } = setup();
    fireEvent.pointerEnter(tile, { pointerType: "touch" });
    fireEvent.pointerDown(tile, {
      pointerId: 2,
      pointerType: "touch",
      clientX: TILE.left + 100,
    });
    // A tap alone does not jump the divider.
    expect(tile).toHaveAttribute("data-mode", "auto");
    fireEvent.pointerMove(tile, {
      pointerId: 2,
      pointerType: "touch",
      clientX: TILE.left + 200,
    });
    expect(tile).toHaveAttribute("data-mode", "manual");
    expect(pos(tile)).toBe("50%");
    // The browser took over for a vertical scroll.
    fireEvent.pointerCancel(tile, { pointerId: 2, pointerType: "touch" });
    fireEvent.pointerLeave(tile, { pointerType: "touch" });
    act(() => vi.advanceTimersByTime(RESUME_DELAY_MS + RETURN_MS));
    expect(tile).toHaveAttribute("data-mode", "auto");
  });

  it("ignores the right mouse button", () => {
    const { tile } = setup();
    fireEvent.pointerDown(tile, {
      pointerId: 1,
      pointerType: "mouse",
      button: 2,
      clientX: TILE.left + 100,
    });
    expect(tile).toHaveAttribute("data-mode", "auto");
  });

  it("can be moved from the keyboard and resumes after focus leaves", () => {
    const { tile, slider } = setup();
    act(() => slider.focus());
    expect(tile).toHaveAttribute("data-mode", "manual");
    expect(pos(tile)).toBe("50%");
    fireEvent.change(slider, { target: { value: "80" } });
    expect(pos(tile)).toBe("80%");
    expect(slider).toHaveAttribute(
      "aria-valuetext",
      "80% restored, 20% original",
    );
    act(() => slider.blur());
    act(() => vi.advanceTimersByTime(RESUME_DELAY_MS + RETURN_MS));
    expect(tile).toHaveAttribute("data-mode", "auto");
  });

  it("keeps the user's position instead of animating back when motion is reduced", () => {
    motion.set(true);
    const { tile, slider } = setup();
    act(() => slider.focus());
    fireEvent.change(slider, { target: { value: "30" } });
    act(() => slider.blur());
    act(() => vi.advanceTimersByTime(RESUME_DELAY_MS + RETURN_MS));
    expect(tile).toHaveAttribute("data-mode", "manual");
    expect(pos(tile)).toBe("30%");
  });

  it("gives up its turn when someone takes it over mid-reveal", () => {
    const { tile } = setup();
    const released = vi.fn();
    document.addEventListener(RELEASE_EVENT, released);
    tile.dataset.playing = "";
    fireEvent.pointerDown(tile, {
      pointerId: 1,
      pointerType: "mouse",
      button: 0,
      clientX: TILE.left + 100,
    });
    expect(tile).not.toHaveAttribute("data-playing");
    expect(released).toHaveBeenCalledTimes(1);
    // Not playing: taking over again announces nothing.
    fireEvent.pointerMove(tile, {
      pointerId: 1,
      pointerType: "mouse",
      clientX: TILE.left + 200,
    });
    expect(released).toHaveBeenCalledTimes(1);
    document.removeEventListener(RELEASE_EVENT, released);
  });

  it("pauses in a hidden tab and gives up its turn off screen", () => {
    let report: (visible: boolean) => void = () => {};
    const disconnect = vi.fn();
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(cb: (entries: { isIntersecting: boolean }[]) => void) {
          report = (visible) => cb([{ isIntersecting: visible }]);
        }
        observe() {}
        disconnect = disconnect;
      },
    );
    const { tile } = setup();
    tile.dataset.playing = "";
    act(() => report(false));
    expect(tile).toHaveAttribute("data-offscreen");
    expect(tile).not.toHaveAttribute("data-playing");
    act(() => report(true));
    expect(tile).not.toHaveAttribute("data-offscreen");

    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(tile).toHaveAttribute("data-tab-hidden");
    hidden.mockReturnValue(false);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(tile).not.toHaveAttribute("data-tab-hidden");
    vi.unstubAllGlobals();
  });

  it("has no axe violations", async () => {
    vi.useRealTimers();
    setup();
    await expectNoAxeViolations(screen.getByTestId("auto-compare"));
  });
});
