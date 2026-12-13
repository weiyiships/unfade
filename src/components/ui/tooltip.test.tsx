// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Button } from "./button";
import { IconTooltip } from "./tooltip";

describe("IconTooltip (#77)", () => {
  it("shows the icon button's name in a tooltip on keyboard focus", async () => {
    const user = userEvent.setup();
    render(
      <IconTooltip label="Zoom in">
        <Button size="icon" aria-label="Zoom in">
          <svg aria-hidden="true" />
        </Button>
      </IconTooltip>,
    );

    await user.tab();

    const button = screen.getByRole("button", { name: "Zoom in" });
    expect(button).toHaveFocus();
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Zoom in");
  });

  it("shows it on hover too, without a provider around it", async () => {
    const user = userEvent.setup();
    render(
      <IconTooltip label="Fullscreen">
        <Button size="icon" aria-label="Fullscreen">
          <svg aria-hidden="true" />
        </Button>
      </IconTooltip>,
    );

    await user.hover(screen.getByRole("button", { name: "Fullscreen" }));

    expect(await screen.findByRole("tooltip")).toHaveTextContent("Fullscreen");
  });
});
