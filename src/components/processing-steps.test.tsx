// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ProcessingStepItem } from "@/lib/domain/processing-steps";
import { expectNoAxeViolations } from "@/test/axe";
import { ProcessingSteps } from "./processing-steps";

const KNOWN: ProcessingStepItem[] = [
  { kind: "restore", label: "General restoration", status: "completed" },
  { kind: "faces", label: "Face enhancement", status: "processing" },
  { kind: "colorize", label: "Colorization", status: "queued" },
];

function stepText(label: string): string {
  return screen.getByText(label).closest("li")?.textContent ?? "";
}

describe("ProcessingSteps (#73)", () => {
  it("shows each step with its status", () => {
    render(
      <ProcessingSteps
        steps={[
          ...KNOWN,
          { kind: "upscale", label: "Upscale 4×", status: "failed" },
        ]}
        stage="Step 2 of 4: Face enhancement"
      />,
    );

    const list = screen.getByRole("list", { name: "Processing steps" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(4);
    expect(stepText("General restoration")).toContain("Completed");
    expect(stepText("Face enhancement")).toContain("In progress");
    expect(stepText("Colorization")).toContain("Queued");
    expect(stepText("Upscale 4×")).toContain("Failed");
    expect(screen.getByText("Step 2 of 4: Face enhancement")).toBeTruthy();
  });

  it("marks each status with its own icon", () => {
    const { container } = render(
      <ProcessingSteps steps={KNOWN} stage="Step 2 of 3: Face enhancement" />,
    );
    const icons = [...container.querySelectorAll("li svg")];
    expect(icons.map((icon) => icon.getAttribute("data-status"))).toEqual([
      "completed",
      "processing",
      "queued",
    ]);
    for (const icon of icons) {
      expect(icon.getAttribute("aria-hidden")).toBe("true");
    }
    // The only spinner is the running step's, and it's indeterminate.
    expect(container.querySelectorAll(".animate-spin")).toHaveLength(1);
  });

  it("lists the steps without a status when the provider has none", () => {
    render(
      <ProcessingSteps
        steps={KNOWN.map((step) => ({ ...step, status: null }))}
        stage="Processing 3 steps"
      />,
    );
    expect(screen.getByText("Processing 3 steps")).toBeTruthy();
    for (const step of KNOWN) {
      const text = stepText(step.label);
      expect(text).not.toMatch(/Completed|In progress|Queued|Failed/);
    }
  });

  it("never renders a percentage, a progress bar, or a time estimate", () => {
    const { container } = render(
      <ProcessingSteps steps={KNOWN} stage="Step 2 of 3: Face enhancement" />,
    );
    expect(container.textContent).not.toMatch(/%|second|minute|remaining/i);
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("announces only the stage line, politely", () => {
    const { container } = render(
      <ProcessingSteps steps={KNOWN} stage="Step 2 of 3: Face enhancement" />,
    );
    const live = container.querySelectorAll("[aria-live]");
    expect(live).toHaveLength(1);
    expect(live[0].getAttribute("aria-live")).toBe("polite");
    expect(live[0].textContent).toBe("Step 2 of 3: Face enhancement");
  });

  it("can leave announcing to another status region", () => {
    const { container } = render(
      <ProcessingSteps
        steps={KNOWN}
        stage="Step 2 of 3: Face enhancement"
        announce={false}
      />,
    );
    expect(container.querySelector("[aria-live]")).toBeNull();
    expect(screen.getByText("Step 2 of 3: Face enhancement")).toBeTruthy();
  });

  it("renders nothing without steps", () => {
    const { container } = render(<ProcessingSteps steps={[]} stage="" />);
    expect(container.innerHTML).toBe("");
  });

  it("has no accessibility violations", async () => {
    const { container } = render(
      <ProcessingSteps steps={KNOWN} stage="Step 2 of 3: Face enhancement" />,
    );
    await expectNoAxeViolations(container);
  });
});
