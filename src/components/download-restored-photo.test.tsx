// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { expectNoAxeViolations } from "@/test/axe";
import { DownloadRestoredPhoto } from "./download-restored-photo";

const ID = "6f1c2f8e-6c1b-4d55-9a57-3f1a3c2b9d10";

describe("DownloadRestoredPhoto", () => {
  it.each([
    ["Download PNG", "png"],
    ["Download JPEG", "jpeg"],
  ])("links %s to the owner-checked download route", (name, format) => {
    render(<DownloadRestoredPhoto restorationId={ID} />);

    const link = screen.getByRole("link", { name });
    expect(link).toHaveAttribute(
      "href",
      `/api/restorations/${ID}/download?format=${format}`,
    );
    // The server names the file; this only asks the browser to save it.
    expect(link).toHaveAttribute("download");
    expect(link).toHaveClass("min-h-11");
  });

  it("groups the links under a label", () => {
    render(<DownloadRestoredPhoto restorationId={ID} />);

    expect(
      screen.getByRole("group", { name: "Download restored photo" }),
    ).toBeInTheDocument();
  });

  it("has no axe violations", async () => {
    const { container } = render(<DownloadRestoredPhoto restorationId={ID} />);

    await expectNoAxeViolations(container);
  });
});
