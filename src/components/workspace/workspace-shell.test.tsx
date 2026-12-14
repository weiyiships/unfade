// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { expectNoAxeViolations } from "@/test/axe";
import { SITE_CONTAINER } from "../site-container";
import { AdjustmentsSection, AdjustmentsSidebar } from "./adjustments-sidebar";
import { WORKSPACE_HEIGHT, WorkspaceShell } from "./workspace-shell";

function setup() {
  return render(
    <WorkspaceShell
      title="Restore your photo"
      toolbar={
        <div role="toolbar" aria-label="Image tools">
          <button type="button">Zoom in</button>
        </div>
      }
      panel={
        <AdjustmentsSidebar
          footer={<button type="button">Restore photo</button>}
        >
          <AdjustmentsSection title="Size">
            <p>64 × 48 px</p>
          </AdjustmentsSection>
        </AdjustmentsSidebar>
      }
    >
      <div role="region" aria-label="Photo" />
    </WorkspaceShell>,
  );
}

describe("WorkspaceShell (#71)", () => {
  it("puts the toolbar and the canvas in main, and the panel in an Adjustments aside", () => {
    setup();

    const main = screen.getByRole("main");
    expect(
      within(main).getByRole("toolbar", { name: "Image tools" }),
    ).toBeInTheDocument();
    expect(
      within(main).getByRole("region", { name: "Photo" }),
    ).toBeInTheDocument();
    const aside = screen.getByRole("complementary", { name: "Adjustments" });
    expect(main).not.toContainElement(aside);
    expect(
      within(aside).getByRole("heading", { level: 2, name: "Adjustments" }),
    ).toBeInTheDocument();
    expect(
      within(aside).getByRole("heading", { level: 3, name: "Size" }),
    ).toBeInTheDocument();
  });

  it("names the page with one h1, for screen readers only", () => {
    setup();

    const h1 = screen.getByRole("heading", { level: 1 });
    expect(h1).toHaveTextContent("Restore your photo");
    expect(h1).toHaveClass("sr-only");
  });

  it("keeps the toolbar, canvas, and primary action inside the viewport-height container", () => {
    const { container } = setup();

    const shell = container.querySelector('[data-slot="workspace-shell"]');
    expect(shell).not.toBeNull();
    for (const name of WORKSPACE_HEIGHT.split(" ")) {
      expect(shell).toHaveClass(name);
    }
    expect(shell).toContainElement(
      screen.getByRole("button", { name: "Restore photo" }),
    );
    expect(shell).toContainElement(screen.getByRole("toolbar"));
    // The canvas area takes the remaining height and can shrink below its content.
    const canvas = container.querySelector('[data-slot="workspace-canvas"]');
    expect(canvas).toHaveClass("lg:flex-1", "lg:min-h-0");
  });

  it("uses the site's content width and padding, so it lines up with the header", () => {
    const { container } = setup();

    const shell = container.querySelector('[data-slot="workspace-shell"]');
    for (const name of SITE_CONTAINER.split(" ")) {
      expect(shell).toHaveClass(name);
    }
  });

  it("puts the footer after the scrolling body, so the action stays in view", () => {
    const { container } = setup();

    const body = container.querySelector('[data-slot="adjustments-body"]');
    const footer = container.querySelector('[data-slot="adjustments-footer"]');
    expect(body).toHaveClass("lg:overflow-y-auto");
    expect(footer).toContainElement(
      screen.getByRole("button", { name: "Restore photo" }),
    );
    expect(body).not.toContainElement(footer as HTMLElement);
  });

  it("can title the panel for a read-only view", () => {
    render(
      <AdjustmentsSidebar title="Details">
        <p>General restoration</p>
      </AdjustmentsSidebar>,
    );

    expect(
      screen.getByRole("complementary", { name: "Details" }),
    ).toBeInTheDocument();
    expect(
      document.querySelector('[data-slot="adjustments-footer"]'),
    ).toBeNull();
  });

  it("can keep the panel heading for screen readers only", () => {
    render(
      <AdjustmentsSidebar hideTitle>
        <p>Options</p>
      </AdjustmentsSidebar>,
    );

    expect(
      screen.getByRole("complementary", { name: "Adjustments" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Adjustments" })).toHaveClass(
      "sr-only",
    );
  });

  it("has no axe violations", async () => {
    const { container } = setup();

    await expectNoAxeViolations(container);
  });
});
