// @vitest-environment jsdom
import { render, renderHook, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "@/test/axe";
import { useImageViewport } from "./use-image-viewport";
import { WorkspaceToolbar } from "./workspace-toolbar";

function setup(props: Partial<Parameters<typeof WorkspaceToolbar>[0]> = {}) {
  const { result } = renderHook(() => useImageViewport());
  const onModeChange = vi.fn();
  const utils = render(
    <WorkspaceToolbar
      viewport={result.current}
      mode="slider"
      onModeChange={onModeChange}
      showModes
      {...props}
    />,
  );
  return { onModeChange, ...utils };
}

describe("WorkspaceToolbar (#71)", () => {
  it("is a labelled toolbar with the comparison view, zoom, and fullscreen", () => {
    setup();

    const toolbar = screen.getByRole("toolbar", { name: "Image tools" });
    expect(
      within(toolbar).getByRole("radiogroup", { name: "Comparison view" }),
    ).toBeInTheDocument();
    expect(
      within(toolbar).getByRole("group", { name: "Zoom" }),
    ).toBeInTheDocument();
    expect(
      within(toolbar).getByRole("button", { name: "Zoom in" }),
    ).toBeInTheDocument();
    expect(
      within(toolbar).getByRole("button", { name: "Fullscreen" }),
    ).toBeInTheDocument();
  });

  it("changes the comparison view", async () => {
    const { onModeChange } = setup();

    await userEvent.click(screen.getByRole("radio", { name: "Side by side" }));

    expect(onModeChange).toHaveBeenCalledWith("side-by-side");
  });

  it("hides the comparison view until there is something to compare", () => {
    setup({ showModes: false });

    expect(
      screen.queryByRole("radiogroup", { name: "Comparison view" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Zoom" })).toBeInTheDocument();
  });

  it("renders the start, status, and end slots inside the toolbar", () => {
    setup({
      label: "Restoration tools",
      start: <a href="/my-photos">Back to My photos</a>,
      status: <span>Restoring</span>,
      end: <a href="/download">Download PNG</a>,
    });

    const toolbar = screen.getByRole("toolbar", { name: "Restoration tools" });
    expect(
      within(toolbar).getByRole("link", { name: "Back to My photos" }),
    ).toBeInTheDocument();
    expect(within(toolbar).getByText("Restoring")).toBeInTheDocument();
    expect(
      within(toolbar).getByRole("link", { name: "Download PNG" }),
    ).toBeInTheDocument();
  });

  it("has a Keyboard shortcuts button (#76)", () => {
    setup();

    expect(
      within(screen.getByRole("toolbar")).getByRole("button", {
        name: "Keyboard shortcuts",
      }),
    ).toBeInTheDocument();
  });

  it("has no axe violations", async () => {
    const { container } = setup({ end: <a href="/d">Download PNG</a> });

    await expectNoAxeViolations(container);
  });
});
