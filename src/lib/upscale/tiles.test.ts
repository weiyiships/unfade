import { describe, expect, it } from "vitest";
import {
  chwToRgba,
  evenSize,
  planTiles,
  rgbaToChw,
  upscaledFileName,
} from "./tiles";

describe("evenSize", () => {
  it.each([
    [1, 2],
    [2, 2],
    [367, 368],
  ])("%i → %i", (value, expected) => {
    expect(evenSize(value)).toBe(expected);
  });
});

describe("planTiles", () => {
  it("covers every pixel exactly once with cores", () => {
    const width = 500;
    const height = 302;
    const hits = new Uint8Array(width * height);
    for (const { core } of planTiles(width, height, 192, 16)) {
      for (let y = core.y; y < core.y + core.height; y++) {
        for (let x = core.x; x < core.x + core.width; x++) {
          hits[y * width + x]++;
        }
      }
    }
    expect(hits.every((n) => n === 1)).toBe(true);
  });

  it("pads inputs inside the image, and every input is even", () => {
    const tiles = planTiles(500, 302, 192, 16);
    for (const { input, core } of tiles) {
      expect(input.x).toBeLessThanOrEqual(core.x);
      expect(input.y).toBeLessThanOrEqual(core.y);
      expect(input.x + input.width).toBeLessThanOrEqual(500);
      expect(input.y + input.height).toBeLessThanOrEqual(302);
      for (const n of [input.x, input.y, input.width, input.height]) {
        expect(n % 2).toBe(0);
      }
    }
    // The second tile in the first row starts 16 px before its core.
    expect(tiles[1].input.x).toBe(192 - 16);
  });

  it("is one tile for a small image", () => {
    expect(planTiles(64, 32)).toEqual([
      {
        input: { x: 0, y: 0, width: 64, height: 32 },
        core: { x: 0, y: 0, width: 64, height: 32 },
      },
    ]);
  });

  it("refuses odd sizes", () => {
    expect(() => planTiles(63, 32)).toThrow(/even/);
  });
});

describe("rgbaToChw and chwToRgba", () => {
  // 2 x 1 image: red, then 50% gray.
  const rgba = new Uint8ClampedArray([255, 0, 0, 255, 128, 128, 128, 255]);

  it("splits channels into planes and scales to [0, 1]", () => {
    const chw = rgbaToChw(rgba, 2, 1);
    expect(chw).toEqual(
      new Float32Array([1, 128 / 255, 0, 128 / 255, 0, 128 / 255]),
    );
  });

  it("round-trips, with opaque alpha", () => {
    const back = chwToRgba(rgbaToChw(rgba, 2, 1), 2, 1, {
      x: 0,
      y: 0,
      width: 2,
      height: 1,
    });
    expect(Array.from(back)).toEqual(Array.from(rgba));
  });

  it("crops, and clamps values outside [0, 1]", () => {
    const chw = new Float32Array([0.5, 1.4, 0, -0.2, 0, 0.1]);
    expect(
      Array.from(chwToRgba(chw, 2, 1, { x: 1, y: 0, width: 1, height: 1 })),
    ).toEqual([255, 0, 26, 255]);
  });
});

describe("upscaledFileName", () => {
  it.each([
    ["grandma.jpg", "grandma-upscaled-2x.png"],
    ["restored.photo.png", "restored.photo-upscaled-2x.png"],
    ["noext", "noext-upscaled-2x.png"],
    [".png", "photo-upscaled-2x.png"],
  ])("%s → %s", (name, expected) => {
    expect(upscaledFileName(name)).toBe(expected);
  });
});
