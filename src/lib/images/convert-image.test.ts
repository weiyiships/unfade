import sharp from "sharp";
import { describe, expect, it } from "vitest";
import type { StoredImage } from "@/lib/storage/image-store";
import { convertImage } from "./convert-image";

// Odd sizes, so a swapped or rounded dimension would show.
const WIDTH = 37;
const HEIGHT = 23;

type Source = "png" | "jpeg" | "webp";

async function makeImage(
  format: Source,
  background = { r: 200, g: 120, b: 40, alpha: 1 },
): Promise<Uint8Array> {
  const base = sharp({
    create: { width: WIDTH, height: HEIGHT, channels: 4, background },
  });
  const encoded =
    format === "png"
      ? base.png()
      : format === "jpeg"
        ? base.jpeg()
        : base.webp();
  return new Uint8Array(await encoded.toBuffer());
}

function stored(bytes: Uint8Array, contentType: string): StoredImage {
  return { body: new Blob([new Uint8Array(bytes)]).stream(), contentType };
}

async function bytesOf(body: ReadableStream<Uint8Array>) {
  return new Uint8Array(await new Response(body).arrayBuffer());
}

// Noise, so JPEG quality makes a clear difference to the file size.
const NOISE_SIDE = 64;
async function noisyPng(): Promise<Uint8Array> {
  const pixels = Buffer.alloc(NOISE_SIDE * NOISE_SIDE * 3);
  let seed = 7;
  for (let i = 0; i < pixels.length; i++) {
    seed = (seed * 48271) % 2147483647; // Park-Miller, deterministic
    pixels[i] = seed % 256;
  }
  return new Uint8Array(
    await sharp(pixels, {
      raw: { width: NOISE_SIDE, height: NOISE_SIDE, channels: 3 },
    })
      .png()
      .toBuffer(),
  );
}

const MIME: Record<Source, string> = {
  png: "image/png",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

describe("convertImage", () => {
  it.each(["png", "jpeg"] as const)(
    "sends a stored %s unchanged when that format is asked for",
    async (format) => {
      const input = await makeImage(format);

      const output = await convertImage(stored(input, MIME[format]), format);

      expect(output.contentType).toBe(MIME[format]);
      expect(await bytesOf(output.body)).toEqual(input);
    },
  );

  it.each([
    ["png", "jpeg"],
    ["jpeg", "png"],
    ["webp", "png"],
    ["webp", "jpeg"],
  ] as const)(
    "converts %s to %s at the same width and height",
    async (from, to) => {
      const input = await makeImage(from);

      const output = await convertImage(stored(input, MIME[from]), to);
      const meta = await sharp(await bytesOf(output.body)).metadata();

      expect(output.contentType).toBe(MIME[to]);
      expect(meta.format).toBe(to);
      expect(meta.width).toBe(WIDTH);
      expect(meta.height).toBe(HEIGHT);
    },
  );

  it("puts transparent areas on white, not black, when making a JPEG", async () => {
    const transparent = await makeImage("png", { r: 0, g: 0, b: 0, alpha: 0 });

    const output = await convertImage(stored(transparent, "image/png"), "jpeg");
    const { data } = await sharp(await bytesOf(output.body))
      .raw()
      .toBuffer({ resolveWithObject: true });

    // First pixel's RGB. JPEG is lossy, so allow a little noise.
    expect(data[0]).toBeGreaterThanOrEqual(250);
    expect(data[1]).toBeGreaterThanOrEqual(250);
    expect(data[2]).toBeGreaterThanOrEqual(250);
  });

  it("keeps PNG transparency when the PNG is converted from WebP", async () => {
    const transparent = await makeImage("webp", { r: 0, g: 0, b: 0, alpha: 0 });

    const output = await convertImage(stored(transparent, "image/webp"), "png");
    const meta = await sharp(await bytesOf(output.body)).metadata();

    expect(meta.hasAlpha).toBe(true);
  });

  it("encodes a JPEG at the requested quality, at the same size in pixels", async () => {
    const input = await noisyPng();

    const low = await bytesOf(
      (await convertImage(stored(input, "image/png"), "jpeg", { quality: 60 }))
        .body,
    );
    const high = await bytesOf(
      (await convertImage(stored(input, "image/png"), "jpeg", { quality: 100 }))
        .body,
    );

    expect(low.length).toBeLessThan(high.length);
    for (const bytes of [low, high]) {
      expect(await sharp(bytes).metadata()).toMatchObject({
        format: "jpeg",
        width: NOISE_SIDE,
        height: NOISE_SIDE,
      });
    }
  });

  it("uses quality 95 when none is asked for", async () => {
    const input = await noisyPng();

    const byDefault = await bytesOf(
      (await convertImage(stored(input, "image/png"), "jpeg")).body,
    );
    const at95 = await bytesOf(
      (await convertImage(stored(input, "image/png"), "jpeg", { quality: 95 }))
        .body,
    );

    expect(byDefault).toEqual(at95);
  });

  it("re-encodes a stored JPEG when a quality is asked for", async () => {
    const input = new Uint8Array(
      await sharp(await noisyPng())
        .jpeg({ quality: 100 })
        .toBuffer(),
    );

    const output = await bytesOf(
      (await convertImage(stored(input, "image/jpeg"), "jpeg", { quality: 60 }))
        .body,
    );

    expect(output).not.toEqual(input);
    expect(output.length).toBeLessThan(input.length);
    expect(await sharp(output).metadata()).toMatchObject({
      width: NOISE_SIDE,
      height: NOISE_SIDE,
    });
  });

  it("rejects bytes that aren't a decodable image when it has to convert", async () => {
    const garbage = new TextEncoder().encode("not an image at all");

    await expect(
      convertImage(stored(garbage, "image/png"), "jpeg"),
    ).rejects.toThrow();
  });
});
