// @vitest-environment jsdom
import { act, fireEvent, render, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ImageViewport } from "./use-image-viewport";
import {
  type ShortcutHistory,
  useWorkspaceShortcuts,
} from "./use-workspace-shortcuts";

function fakeViewport(extra: Partial<ImageViewport> = {}): ImageViewport {
  return {
    state: { content: null, container: null, viewport: null },
    dispatch: vi.fn(),
    ready: true,
    zoomLabel: "100%",
    canZoomIn: true,
    canZoomOut: true,
    zoomIn: vi.fn(),
    zoomOut: vi.fn(),
    fit: vi.fn(),
    actualSize: vi.fn(),
    zoomTo: vi.fn(),
    isFullscreen: false,
    isFallbackFullscreen: false,
    toggleFullscreen: vi.fn(),
    fullscreenRef: vi.fn(),
    panOverride: false,
    setPanOverride: vi.fn(),
    ...extra,
  } as ImageViewport;
}

function fakeHistory(extra: Partial<ShortcutHistory> = {}): ShortcutHistory {
  return {
    canUndo: true,
    canRedo: true,
    undo: vi.fn(),
    redo: vi.fn(),
    ...extra,
  };
}

function setup(
  viewport = fakeViewport(),
  history: ShortcutHistory | undefined = fakeHistory(),
) {
  renderHook(() => useWorkspaceShortcuts({ viewport, history }));
  return { viewport, history };
}

function press(init: KeyboardEventInit, target: Element = document.body) {
  return fireEvent.keyDown(target, init);
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("useWorkspaceShortcuts (#76)", () => {
  it("zooms in, out, to fit, and to 100%", () => {
    const { viewport } = setup();

    press({ key: "+" });
    press({ key: "=" });
    press({ key: "-" });
    press({ key: "0" });
    press({ key: "1" });

    expect(viewport.zoomIn).toHaveBeenCalledTimes(2);
    expect(viewport.zoomOut).toHaveBeenCalledTimes(1);
    expect(viewport.fit).toHaveBeenCalledTimes(1);
    expect(viewport.actualSize).toHaveBeenCalledTimes(1);
  });

  it("does not zoom past the limits, like the disabled buttons", () => {
    const { viewport } = setup(
      fakeViewport({ canZoomIn: false, canZoomOut: false }),
    );

    press({ key: "+" });
    press({ key: "-" });

    expect(viewport.zoomIn).not.toHaveBeenCalled();
    expect(viewport.zoomOut).not.toHaveBeenCalled();
  });

  it("does nothing before the canvas is ready", () => {
    const { viewport } = setup(fakeViewport({ ready: false }));

    press({ key: "0" });
    press({ key: "1" });

    expect(viewport.fit).not.toHaveBeenCalled();
    expect(viewport.actualSize).not.toHaveBeenCalled();
  });

  it("undoes and redoes with Ctrl outside Apple platforms", () => {
    const { history } = setup();

    const undo = press({ key: "z", ctrlKey: true });
    press({ key: "Z", ctrlKey: true, shiftKey: true });
    press({ key: "y", ctrlKey: true });

    expect(undo).toBe(false); // default prevented
    expect(history?.undo).toHaveBeenCalledTimes(1);
    expect(history?.redo).toHaveBeenCalledTimes(2);
  });

  it("skips undo and redo when history can't move", () => {
    const { history } = setup(
      fakeViewport(),
      fakeHistory({ canUndo: false, canRedo: false }),
    );

    press({ key: "z", ctrlKey: true });
    press({ key: "y", ctrlKey: true });

    expect(history?.undo).not.toHaveBeenCalled();
    expect(history?.redo).not.toHaveBeenCalled();
  });

  it("works without a history", () => {
    const { viewport } = setup(fakeViewport(), undefined);

    press({ key: "z", ctrlKey: true });
    press({ key: "+" });

    expect(viewport.zoomIn).toHaveBeenCalledTimes(1);
  });

  it("exits fullscreen on Escape", () => {
    const { viewport } = setup(
      fakeViewport({ isFullscreen: true, isFallbackFullscreen: true }),
    );

    press({ key: "Escape" });

    expect(viewport.toggleFullscreen).toHaveBeenCalledTimes(1);
  });

  it("never enters fullscreen on Escape once it has already exited", () => {
    // Native fullscreen: the browser left it before the key reached us.
    const { viewport } = setup(fakeViewport({ isFullscreen: true }));

    press({ key: "Escape" });

    expect(viewport.toggleFullscreen).not.toHaveBeenCalled();
  });

  it("holds the pan tool while Space is down, without scrolling the page", () => {
    const { viewport } = setup();

    const down = press({ key: " " });
    press({ key: " ", repeat: true });
    expect(down).toBe(false);
    expect(viewport.setPanOverride).toHaveBeenLastCalledWith(true);

    fireEvent.keyUp(document.body, { key: " " });
    expect(viewport.setPanOverride).toHaveBeenLastCalledWith(false);
  });

  it("drops the pan tool when the window loses focus", () => {
    const { viewport } = setup();

    press({ key: " " });
    act(() => {
      window.dispatchEvent(new Event("blur"));
    });

    expect(viewport.setPanOverride).toHaveBeenLastCalledWith(false);
  });

  it("ignores keys typed in inputs and the slider", () => {
    const { viewport, history } = setup();
    const { getByLabelText } = render(
      <>
        <input aria-label="Name" />
        <input aria-label="Divider" type="range" />
        <textarea aria-label="Notes" />
      </>,
    );

    for (const name of ["Name", "Divider", "Notes"]) {
      const field = getByLabelText(name);
      expect(press({ key: "0" }, field)).toBe(true);
      press({ key: "z", ctrlKey: true }, field);
      press({ key: " " }, field);
    }

    expect(viewport.fit).not.toHaveBeenCalled();
    expect(history?.undo).not.toHaveBeenCalled();
    expect(viewport.setPanOverride).not.toHaveBeenCalled();
  });

  it("leaves Space to a focused button", () => {
    const { viewport } = setup();
    const { getByRole } = render(<button type="button">Zoom in</button>);

    expect(press({ key: " " }, getByRole("button"))).toBe(true);
    expect(viewport.setPanOverride).not.toHaveBeenCalled();
  });

  it("ignores keys while a dialog is open", () => {
    const { viewport, history } = setup();
    render(<div role="dialog" data-state="open" />);

    press({ key: "+" });
    press({ key: "z", ctrlKey: true });

    expect(viewport.zoomIn).not.toHaveBeenCalled();
    expect(history?.undo).not.toHaveBeenCalled();
  });

  it("ignores keys during IME composition", () => {
    const { viewport } = setup();

    press({ key: "1", isComposing: true });

    expect(viewport.actualSize).not.toHaveBeenCalled();
  });

  it("leaves the browser's Ctrl zoom alone", () => {
    const { viewport } = setup();

    expect(press({ key: "=", ctrlKey: true })).toBe(true);
    expect(viewport.zoomIn).not.toHaveBeenCalled();
  });

  it("stops listening on unmount", () => {
    const viewport = fakeViewport();
    const { unmount } = renderHook(() => useWorkspaceShortcuts({ viewport }));

    unmount();
    press({ key: "+" });

    expect(viewport.zoomIn).not.toHaveBeenCalled();
  });
});
