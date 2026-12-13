// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { expectNoAxeViolations } from "@/test/axe";
import { ImageMetadata } from "./image-metadata";

const EXACT = { maxInputSide: null, exact: true };
const APPROXIMATE = { maxInputSide: null, exact: false };
const SELFHOSTED = { maxInputSide: 1280, exact: true };

/** The value next to a term in the description list. */
function valueOf(term: string): string {
  const dt = screen.getByText(term, { selector: "dt" });
  const dd = dt.nextElementSibling;
  if (dd?.tagName !== "DD") throw new Error(`No value for ${term}`);
  return dd.textContent ?? "";
}

describe("ImageMetadata (#70)", () => {
  it("shows the original's dimensions and megapixels", () => {
    render(
      <ImageMetadata
        original={{ width: 640, height: 480 }}
        options={null}
        sizeRules={EXACT}
      />,
    );
    expect(valueOf("Original")).toBe("640 × 480 px · 0.31 MP");
    expect(screen.queryByText(/Expected/)).toBeNull();
    expect(screen.queryByText("Output")).toBeNull();
  });

  it("shows the expected output before processing, labeled Expected", () => {
    render(
      <ImageMetadata
        original={{ width: 640, height: 480 }}
        options={{ upscale: 4 }}
        sizeRules={EXACT}
      />,
    );
    expect(valueOf("Expected")).toBe("2560 × 1920 px · 4.9 MP");
  });

  it("says Expected about when the provider's size isn't verified", () => {
    render(
      <ImageMetadata
        original={{ width: 640, height: 480 }}
        options={{ upscale: 2 }}
        sizeRules={APPROXIMATE}
      />,
    );
    expect(valueOf("Expected about")).toBe("1280 × 960 px · 1.2 MP");
  });

  it("applies the provider's input cap and says so", () => {
    render(
      <ImageMetadata
        original={{ width: 3000, height: 2000 }}
        options={{ upscale: 2 }}
        sizeRules={SELFHOSTED}
      />,
    );
    expect(valueOf("Expected")).toBe("2560 × 1706 px · 4.4 MP");
    expect(
      screen.getByText(
        "Photos larger than 1280 px on the long side are reduced to 1280 px before restoring.",
      ),
    ).toBeInTheDocument();
  });

  it("doesn't mention the cap for a photo under it", () => {
    render(
      <ImageMetadata
        original={{ width: 640, height: 480 }}
        options={{ upscale: 2 }}
        sizeRules={SELFHOSTED}
      />,
    );
    expect(screen.queryByText(/reduced to/)).toBeNull();
  });

  it("shows the measured output after processing, instead of the estimate", async () => {
    const { container } = render(
      <ImageMetadata
        original={{ width: 640, height: 480 }}
        options={{ upscale: 2 }}
        sizeRules={EXACT}
        output={{ width: 1280, height: 960 }}
      />,
    );
    expect(valueOf("Output")).toBe("1280 × 960 px · 1.2 MP (2× larger)");
    expect(screen.queryByText(/Expected/)).toBeNull();
    await expectNoAxeViolations(container);
  });

  it("reports the measured ratio even when it differs from the estimate", () => {
    render(
      <ImageMetadata
        original={{ width: 3000, height: 2000 }}
        options={{ upscale: 2 }}
        sizeRules={SELFHOSTED}
        output={{ width: 2560, height: 1706 }}
      />,
    );
    expect(valueOf("Output")).toBe("2560 × 1706 px · 4.4 MP (0.85× smaller)");
  });

  it("shows no ratio when the output has the original's size", () => {
    render(
      <ImageMetadata
        original={{ width: 640, height: 480 }}
        options={{ restore: true }}
        sizeRules={EXACT}
        output={{ width: 640, height: 480 }}
      />,
    );
    expect(valueOf("Output")).toBe("640 × 480 px · 0.31 MP");
  });
});
