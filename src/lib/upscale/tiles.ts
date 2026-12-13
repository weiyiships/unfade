/**
 * Pure helpers for in-browser 2x upscaling (Real-ESRGAN x2plus in
 * onnxruntime-web). The model runs tile by tile to bound GPU and WASM memory,
 * with overlap so tile seams don't show. x2plus needs even input sizes, so
 * the caller pads the image to even width and height first; with an even tile
 * and pad every tile is then even too.
 */

export const SCALE = 2;
export const TILE = 192;
export const TILE_PAD = 16;
/** Larger inputs are refused: the 2x result would be too big for a browser tab. */
export const MAX_INPUT_SIDE = 2048;

export type Rect = { x: number; y: number; width: number; height: number };

export type Tile = {
  /** The padded region fed to the model. */
  input: Rect;
  /** The unpadded region it is responsible for, in input pixels. */
  core: Rect;
};

export function evenSize(value: number): number {
  return value + (value % 2);
}

export function planTiles(
  width: number,
  height: number,
  tile = TILE,
  pad = TILE_PAD,
): Tile[] {
  if (width % 2 || height % 2 || tile % 2 || pad % 2) {
    throw new Error("Sizes, tile, and pad must be even");
  }
  const tiles: Tile[] = [];
  for (let y = 0; y < height; y += tile) {
    for (let x = 0; x < width; x += tile) {
      const x0 = Math.max(x - pad, 0);
      const y0 = Math.max(y - pad, 0);
      const x1 = Math.min(x + tile + pad, width);
      const y1 = Math.min(y + tile + pad, height);
      tiles.push({
        input: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 },
        core: {
          x,
          y,
          width: Math.min(tile, width - x),
          height: Math.min(tile, height - y),
        },
      });
    }
  }
  return tiles;
}

/** RGBA bytes (canvas ImageData) → float32 NCHW RGB in [0, 1]. */
export function rgbaToChw(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): Float32Array {
  const plane = width * height;
  const out = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++) {
    out[i] = rgba[i * 4] / 255;
    out[plane + i] = rgba[i * 4 + 1] / 255;
    out[2 * plane + i] = rgba[i * 4 + 2] / 255;
  }
  return out;
}

/**
 * Float32 NCHW RGB (the model's output) → RGBA bytes, copying only the
 * `crop` region of a `width` x `height` tensor.
 */
export function chwToRgba(
  chw: Float32Array,
  width: number,
  height: number,
  crop: Rect,
): Uint8ClampedArray<ArrayBuffer> {
  const plane = width * height;
  const out = new Uint8ClampedArray(crop.width * crop.height * 4);
  for (let row = 0; row < crop.height; row++) {
    for (let col = 0; col < crop.width; col++) {
      const src = (crop.y + row) * width + crop.x + col;
      const dst = (row * crop.width + col) * 4;
      // Uint8ClampedArray clamps and rounds.
      out[dst] = chw[src] * 255;
      out[dst + 1] = chw[plane + src] * 255;
      out[dst + 2] = chw[2 * plane + src] * 255;
      out[dst + 3] = 255;
    }
  }
  return out;
}

/** "photo.png" → "photo-upscaled-2x.png". */
export function upscaledFileName(name: string): string {
  const base = name.replace(/\.[^./]+$/, "") || "photo";
  return `${base}-upscaled-2x.png`;
}
