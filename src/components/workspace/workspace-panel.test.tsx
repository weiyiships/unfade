// @vitest-environment jsdom
import {
  act,
  render,
  renderHook,
  screen,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { expectNoAxeViolations } from "@/test/axe";
import { installMatchMedia } from "@/test/match-media";
import { AdjustmentsSection, AdjustmentsSidebar } from "./adjustments-sidebar";
import { useImageViewport } from "./use-image-viewport";
import { WorkspaceShell } from "./workspace-shell";
import { WorkspaceToolbar } from "./workspace-toolbar";

const original = window.matchMedia;
afterEach(() => {
  window.matchMedia = original;
});

function setup({ title }: { title?: string } = {}) {
  const { result } = renderHook(() => useImageViewport());
  return render(
    <WorkspaceShell
      title="Restore your photo"
      toolbar={
        <WorkspaceToolbar
          viewport={result.current}
          mode="slider"
          onModeChange={() => {}}
          showModes={false}
        />
      }
      panel={
        <AdjustmentsSidebar
          title={title}
          footer={<button type="button">Restore photo</button>}
        >
          <AdjustmentsSection title="Image size">
            <p>64 × 48 px</p>
          </AdjustmentsSection>
        </AdjustmentsSidebar>
      }
    >
      <div role="region" aria-label="Photo" />
    </WorkspaceShell>,
  );
}

describe("the workspace panel below lg (#77)", () => {
  it("keeps the primary action on the page and moves the adjustments into a sheet", () => {
    installMatchMedia(false);
    setup();

    const aside = screen.getByRole("complementary", { name: "Adjustments" });
    expect(
      within(aside).getByRole("button", { name: "Restore photo" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("64 × 48 px")).not.toBeInTheDocument();

    const toolbar = screen.getByRole("toolbar", { name: "Image tools" });
    const trigger = within(toolbar).getByRole("button", {
      name: "Adjustments",
    });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
  });

  it("opens and closes the sheet from the keyboard, and returns focus to the button", async () => {
    installMatchMedia(false);
    const user = userEvent.setup();
    setup();

    const trigger = screen.getByRole("button", { name: "Adjustments" });
    trigger.focus();
    await user.keyboard("{Enter}");

    const sheet = await screen.findByRole("dialog", { name: "Adjustments" });
    expect(within(sheet).getByText("64 × 48 px")).toBeInTheDocument();
    expect(
      within(sheet).getByRole("heading", { level: 3, name: "Image size" }),
    ).toBeInTheDocument();
    expect(sheet).toContainElement(document.activeElement as HTMLElement);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(
      within(sheet).getByRole("button", { name: "Close" }),
    ).toBeInTheDocument();

    await user.keyboard("{Escape}");

    expect(
      screen.queryByRole("dialog", { name: "Adjustments" }),
    ).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("names the button and the sheet after the panel", async () => {
    installMatchMedia(false);
    const user = userEvent.setup();
    setup({ title: "Details" });

    await user.click(screen.getByRole("button", { name: "Details" }));

    expect(
      await screen.findByRole("dialog", { name: "Details" }),
    ).toBeInTheDocument();
  });

  it("has no axe violations with the sheet open", async () => {
    installMatchMedia(false);
    const user = userEvent.setup();
    setup();

    await user.click(screen.getByRole("button", { name: "Adjustments" }));
    await screen.findByRole("dialog", { name: "Adjustments" });

    await expectNoAxeViolations(document.body);
  });
});

describe("the workspace panel on lg and up (#77)", () => {
  it("shows the adjustments in the aside, with no sheet button", () => {
    installMatchMedia(true);
    setup();

    const aside = screen.getByRole("complementary", { name: "Adjustments" });
    expect(within(aside).getByText("64 × 48 px")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Adjustments" }),
    ).not.toBeInTheDocument();
  });

  it("closes an open sheet when the window grows to lg", async () => {
    const media = installMatchMedia(false);
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole("button", { name: "Adjustments" }));
    await screen.findByRole("dialog", { name: "Adjustments" });

    act(() => media.set(true));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(
      within(
        screen.getByRole("complementary", { name: "Adjustments" }),
      ).getByText("64 × 48 px"),
    ).toBeInTheDocument();
  });

  it("renders the aside before the media query is known (server, first paint)", () => {
    Reflect.deleteProperty(window, "matchMedia");
    setup();

    expect(
      within(
        screen.getByRole("complementary", { name: "Adjustments" }),
      ).getByText("64 × 48 px"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Adjustments" }),
    ).not.toBeInTheDocument();
  });
});
