import { describe, expect, it } from "vitest";
import {
  expectedOutputSize,
  fitLongSide,
  formatDimensions,
  formatMegapixels,
  formatSizeChange,
  isInputCapped,
  megapixels,
  upscaleFactor,
  upscaleLabel,
  zoomLabel,
} from "./image-dimensions";

describe("upscaleFactor", () => {
  it("is the chosen factor, or 1 when upscaling is off", () => {
    expect(upscaleFactor({ upscale: 2 })).toBe(2);
    expect(upscaleFactor({ upscale: 4 })).toBe(4);
    expect(upscaleFactor({ restore: true })).toBe(1);
    expect(upscaleFactor({})).toBe(1);
  });
});

describe("fitLongSide (mirrors local-restorer shrink())", () => {
  it("leaves an image at or under the cap alone", () => {
    expect(fitLongSide({ width: 1280, height: 720 }, 1280)).toEqual({
      width: 1280,
      height: 720,
    });
    expect(fitLongSide({ width: 640, height: 480 }, 1280)).toEqual({
      width: 640,
      height: 480,
    });
  });

  it("scales the long side down to the cap, keeping the aspect ratio", () => {
    expect(fitLongSide({ width: 3000, height: 2000 }, 1280)).toEqual({
      width: 1280,
      height: 853,
    });
    expect(fitLongSide({ width: 2000, height: 4000 }, 1280)).toEqual({
      width: 640,
      height: 1280,
    });
  });

  it("rounds halves to even, like Python's round()", () => {
    // 2560 x 5 → ratio 0.5 → 1280 x 2.5 → Python round(2.5) == 2.
    expect(fitLongSide({ width: 2560, height: 5 }, 1280)).toEqual({
      width: 1280,
      height: 2,
    });
    // 2560 x 7 → 3.5 → 4.
    expect(fitLongSide({ width: 2560, height: 7 }, 1280)).toEqual({
      width: 1280,
      height: 4,
    });
  });

  it("never rounds a side down to zero", () => {
    expect(fitLongSide({ width: 20000, height: 1 }, 1280)).toEqual({
      width: 1280,
      height: 1,
    });
  });
});

describe("isInputCapped", () => {
  it("is true only when a cap exists and the long side exceeds it", () => {
    expect(isInputCapped({ width: 3000, height: 2000 }, 1280)).toBe(true);
    expect(isInputCapped({ width: 1280, height: 2000 }, 1280)).toBe(true);
    expect(isInputCapped({ width: 1280, height: 1280 }, 1280)).toBe(false);
    expect(isInputCapped({ width: 3000, height: 2000 }, null)).toBe(false);
    expect(isInputCapped({ width: 3000, height: 2000 })).toBe(false);
  });
});

describe("expectedOutputSize", () => {
  const original = { width: 640, height: 480 };

  it("is the original size without upscaling", () => {
    expect(expectedOutputSize(original, { restore: true })).toEqual(original);
  });

  it("multiplies both sides by the upscale factor", () => {
    expect(expectedOutputSize(original, { upscale: 2 })).toEqual({
      width: 1280,
      height: 960,
    });
    expect(expectedOutputSize(original, { upscale: 4 })).toEqual({
      width: 2560,
      height: 1920,
    });
  });

  it("applies the provider's input cap before upscaling", () => {
    // The #70 example: a 3000 px photo upscaled 2× comes out at 2560 px.
    expect(
      expectedOutputSize(
        { width: 3000, height: 2000 },
        { upscale: 2 },
        { maxInputSide: 1280 },
      ),
    ).toEqual({ width: 2560, height: 1706 });
    expect(
      expectedOutputSize(
        { width: 3000, height: 2000 },
        { restore: true },
        { maxInputSide: 1280 },
      ),
    ).toEqual({ width: 1280, height: 853 });
  });

  it("ignores a null cap and a cap the photo is under", () => {
    expect(
      expectedOutputSize(original, { upscale: 4 }, { maxInputSide: null }),
    ).toEqual({ width: 2560, height: 1920 });
    expect(
      expectedOutputSize(original, { upscale: 4 }, { maxInputSide: 1280 }),
    ).toEqual({ width: 2560, height: 1920 });
  });
});

describe("megapixels and formatting", () => {
  it("counts megapixels as width × height / 1,000,000", () => {
    expect(megapixels({ width: 4000, height: 3000 })).toBe(12);
    expect(megapixels({ width: 640, height: 480 })).toBeCloseTo(0.3072);
  });

  it("formats megapixels with one decimal, and two significant digits under 1 MP", () => {
    expect(formatMegapixels({ width: 4000, height: 3000 })).toBe("12.0 MP");
    expect(formatMegapixels({ width: 2560, height: 1920 })).toBe("4.9 MP");
    expect(formatMegapixels({ width: 1000, height: 1000 })).toBe("1.0 MP");
    expect(formatMegapixels({ width: 640, height: 480 })).toBe("0.31 MP");
    expect(formatMegapixels({ width: 10, height: 10 })).toBe("0.0001 MP");
  });

  it("formats dimensions as W × H px", () => {
    expect(formatDimensions({ width: 640, height: 480 })).toBe("640 × 480 px");
  });
});

describe("wording: AI upscaling vs canvas zoom (#70)", () => {
  it("labels the AI step as Upscale with a ×", () => {
    expect(upscaleLabel(2)).toBe("Upscale 2×");
    expect(upscaleLabel(4)).toBe("Upscale 4×");
  });

  it("labels canvas zoom as a percentage", () => {
    expect(zoomLabel(1)).toBe("Zoom 100%");
    expect(zoomLabel(2)).toBe("Zoom 200%");
    expect(zoomLabel(0.5)).toBe("Zoom 50%");
    expect(zoomLabel(1 / 3)).toBe("Zoom 33%");
  });
});

describe("formatSizeChange (measured, not assumed)", () => {
  const original = { width: 640, height: 480 };

  it("reports the measured width ratio with two significant digits", () => {
    expect(formatSizeChange(original, { width: 1280, height: 960 })).toBe(
      "2× larger",
    );
    expect(formatSizeChange(original, { width: 960, height: 720 })).toBe(
      "1.5× larger",
    );
    expect(formatSizeChange(original, { width: 211, height: 158 })).toBe(
      "0.33× smaller",
    );
  });

  it("is null for the same width or an unknown original", () => {
    expect(formatSizeChange(original, original)).toBeNull();
    expect(formatSizeChange({ width: 0, height: 0 }, original)).toBeNull();
    // 641 / 640 rounds to 1.0: not worth a "1× larger".
    expect(formatSizeChange(original, { width: 641, height: 480 })).toBeNull();
  });
});
