// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { expectNoAxeViolations } from "@/test/axe";
import { FeatureShowcase } from "./feature-showcase";

describe("FeatureShowcase", () => {
  it("shows one comparison per restoration option, in pipeline order", () => {
    render(<FeatureShowcase />);
    const items = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(
      items.map((li) => within(li).getByRole("heading").textContent),
    ).toEqual(["Repair damage", "Sharpen faces", "Add color", "Upscale"]);
    for (const li of items) {
      expect(within(li).getAllByRole("img")).toHaveLength(2);
      expect(within(li).getByRole("slider")).toBeInTheDocument();
    }
  });

  it("names every photo as an illustrative example", () => {
    render(<FeatureShowcase />);
    for (const img of screen.getAllByRole("img")) {
      expect(img).toHaveAccessibleName(
        /^Illustrative example, (before|after):/,
      );
    }
  });

  it("lazy-loads every photo with responsive sizes", () => {
    render(<FeatureShowcase />);
    for (const img of screen.getAllByRole("img")) {
      expect(img).toHaveAttribute("loading", "lazy");
      expect(img).toHaveAttribute("sizes");
    }
  });

  it("has no axe violations", async () => {
    const { container } = render(<FeatureShowcase />);
    await expectNoAxeViolations(container);
  });
});
