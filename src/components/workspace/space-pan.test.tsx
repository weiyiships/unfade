// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CompareImages } from "@/components/compare-images";
import { useImageViewport } from "./use-image-viewport";
import { useWorkspaceShortcuts } from "./use-workspace-shortcuts";

// #76: holding Space turns the whole canvas into a pan surface, divider
// included, with a grab cursor; releasing it restores the divider.

const CANVAS = { width: 800, height: 400 };
const isCanvas = (el: Element) =>
  el instanceof HTMLElement && el.dataset.slot === "image-canvas";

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
    return isCanvas(this) || this.parentElement?.dataset.slot === "image-canvas"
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

function Workspace() {
  const viewport = useImageViewport();
  useWorkspaceShortcuts({ viewport });
  return (
    <CompareImages
      originalSrc="/original"
      restoredSrc="/restored"
      viewport={viewport}
    />
  );
}

function load(name: string, width: number, height: number) {
  const img = screen.getByRole("img", { name });
  Object.defineProperty(img, "naturalWidth", { value: width });
  Object.defineProperty(img, "naturalHeight", { value: height });
  fireEvent.load(img);
}

function transform() {
  return screen.getAllByTestId("canvas-transform")[0]?.style.transform;
}

function drag(target: Element, from: number, to: number) {
  const base = { pointerId: 1, pointerType: "mouse", clientY: 100 };
  fireEvent.pointerDown(target, { ...base, clientX: from });
  fireEvent.pointerMove(target, { ...base, clientX: to });
  fireEvent.pointerUp(target, { ...base, clientX: to });
}

const slider = () =>
  screen.getByRole("slider", { name: "Compare before and after" });

describe("Space + drag (#76)", () => {
  it("pans from anywhere on the canvas while Space is held", () => {
    render(<Workspace />);
    load("Original photo", 1600, 1200);
    load("Restored photo", 1600, 1200);
    fireEvent.keyDown(document.body, { key: "1" }); // 100%: room to pan
    const before = transform();

    fireEvent.keyDown(document.body, { key: " " });
    const surface = screen.getByTestId("pan-override");
    expect(surface).toHaveClass("cursor-grab");
    expect(surface).toHaveClass("active:cursor-grabbing");
    // Over the divider (at 400px), the drag pans instead of moving it.
    drag(surface, 404, 304);

    expect(transform()).not.toBe(before);
    expect(slider()).toHaveValue("50");

    fireEvent.keyUp(document.body, { key: " " });
    expect(screen.queryByTestId("pan-override")).not.toBeInTheDocument();
    const panned = transform();
    drag(screen.getByTestId("compare-divider"), 404, 204);
    expect(slider()).toHaveValue("25");
    expect(transform()).toBe(panned);
  });
});
