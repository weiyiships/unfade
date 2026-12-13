// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "@/test/axe";
import { BrowserUpscaleButton } from "./browser-upscale-button";

const SRC = "/api/restorations/r1/image";
const MODEL = "https://huggingface.co/someone/unfade/resolve/main/x2.onnx";

beforeEach(() => {
  vi.stubGlobal("URL", {
    ...URL,
    createObjectURL: vi.fn(() => "blob:upscaled"),
    revokeObjectURL: vi.fn(),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("BrowserUpscaleButton", () => {
  it("renders nothing without a model URL", () => {
    const { container } = render(
      <BrowserUpscaleButton src={SRC} modelUrl="" upscale={vi.fn()} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("upscales the shown image, shows progress, then offers the PNG", async () => {
    let finish: (blob: Blob) => void = () => {};
    const upscale = vi.fn(
      (options: { onProgress?: (fraction: number) => void }) => {
        options.onProgress?.(0.5);
        return new Promise<Blob>((resolve) => (finish = resolve));
      },
    );
    render(
      <BrowserUpscaleButton
        src={SRC}
        fileName="grandma.jpg"
        modelUrl={MODEL}
        upscale={upscale}
      />,
    );

    await userEvent.click(
      screen.getByRole("button", { name: /upscale 2x on this device/i }),
    );
    expect(upscale).toHaveBeenCalledWith(
      expect.objectContaining({ src: SRC, modelUrl: MODEL }),
    );
    expect(
      screen.getByRole("button", { name: /upscaling on your device/i }),
    ).toBeDisabled();
    expect(
      screen.getByRole("progressbar", { name: /upscaling progress/i }),
    ).toBeInTheDocument();

    finish(new Blob(["png"], { type: "image/png" }));
    const link = await screen.findByRole("link", {
      name: /download 2x upscaled png/i,
    });
    expect(link).toHaveAttribute("href", "blob:upscaled");
    expect(link).toHaveAttribute("download", "grandma-upscaled-2x.png");
  });

  it("shows an error and lets the user try again", async () => {
    const upscale = vi
      .fn()
      .mockRejectedValueOnce(new Error("WebGPU lost"))
      .mockResolvedValueOnce(new Blob(["png"]));
    render(
      <BrowserUpscaleButton src={SRC} modelUrl={MODEL} upscale={upscale} />,
    );

    const button = screen.getByRole("button", { name: /upscale 2x/i });
    await userEvent.click(button);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /upscaling on this device failed/i,
    );
    // The raw error stays out of the page.
    expect(screen.queryByText(/WebGPU lost/)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /upscale 2x/i }));
    expect(
      await screen.findByRole("link", { name: /download/i }),
    ).toBeVisible();
  });

  it("explains when the image is too large", async () => {
    const tooLarge = Object.assign(
      new Error("Images up to 2048 px on the long side can be upscaled."),
      { name: "UpscaleTooLargeError" },
    );
    render(
      <BrowserUpscaleButton
        src={SRC}
        modelUrl={MODEL}
        upscale={vi.fn().mockRejectedValue(tooLarge)}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: /upscale 2x/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/2048 px/);
  });

  it("has no axe violations", async () => {
    const { container } = render(
      <BrowserUpscaleButton src={SRC} modelUrl={MODEL} upscale={vi.fn()} />,
    );
    await expectNoAxeViolations(container);
  });
});
