// @vitest-environment jsdom
import { render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { CompareModeToggle } from "./compare-mode-toggle";
import { ImageCanvas } from "./image-canvas";
import { KeyboardShortcutsButton } from "./keyboard-shortcuts-button";
import { useImageViewport } from "./use-image-viewport";
import { ZoomControls } from "./zoom-controls";

// #77: every icon-only button has an accessible name and a tooltip, and
// every control (the canvas included) shows a focus-visible ring.

describe("icon-only workspace buttons (#77)", () => {
  it("give each zoom button a tooltip with its name", async () => {
    const user = userEvent.setup();
    const { result } = renderHook(() => useImageViewport());
    render(<ZoomControls viewport={result.current} />);

    await user.hover(screen.getByRole("button", { name: "Fullscreen" }));
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Fullscreen");
    // Zoom in and out start disabled (nothing is measured yet), so they
    // can't be hovered here; they are tooltip triggers all the same.
    for (const name of ["Zoom out", "Zoom in"]) {
      expect(screen.getByRole("button", { name })).toHaveAttribute(
        "data-state",
        "closed",
      );
    }
  });

  it("give the comparison views a tooltip, since below sm they are icons only", async () => {
    const user = userEvent.setup();
    render(<CompareModeToggle mode="slider" onModeChange={() => {}} />);

    await user.hover(screen.getByRole("radio", { name: "Side by side" }));

    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "Side by side",
    );
    // The tooltip doesn't take over the toggle's own state, which styles it.
    expect(screen.getByRole("radio", { name: "Slider" })).toHaveAttribute(
      "data-state",
      "on",
    );
    expect(screen.getByRole("radio", { name: "Side by side" })).toHaveAttribute(
      "data-state",
      "off",
    );
  });
  it("give the keyboard shortcuts button a tooltip, and it still opens its list", async () => {
    const user = userEvent.setup();
    render(<KeyboardShortcutsButton />);
    const button = screen.getByRole("button", { name: "Keyboard shortcuts" });

    await user.hover(button);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "Keyboard shortcuts",
    );

    await user.click(button);
    expect(
      await screen.findByRole("dialog", { name: "Keyboard shortcuts" }),
    ).toBeInTheDocument();
  });
});

describe("the image canvas (#77)", () => {
  it("can take keyboard focus, and shows a focus-visible ring", async () => {
    const user = userEvent.setup();
    const { result } = renderHook(() => useImageViewport());
    render(
      <ImageCanvas viewport={result.current} label="Photo">
        <span />
      </ImageCanvas>,
    );

    await user.tab();

    const canvas = screen.getByRole("region", { name: "Photo" });
    expect(canvas).toHaveFocus();
    expect(canvas).toHaveClass("focus-visible:ring-3");
  });
});
