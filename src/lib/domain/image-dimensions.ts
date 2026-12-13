import type { RestorationOptions } from "@/lib/validation/restoration-options";

/** Pixel size of an image. */
export type ImageSize = { width: number; height: number };

/**
 * What the page knows about the selected provider's output size, from the
 * server. `maxInputSide`: the provider shrinks larger inputs to this long side
 * before every step (null: no known cap). `exact`: whether the expected size
 * follows from the code; false means a step may change the size in ways we
 * haven't verified, so the UI says "Expected about".
 */
export type OutputSizeRules = { maxInputSide: number | null; exact: boolean };

/** The AI upscale factor the options ask for, 1 when upscaling is off. */
export function upscaleFactor(options: Partial<RestorationOptions>): number {
  return options.upscale ?? 1;
}

/** Python's round(): halves go to the even neighbor. */
function roundHalfEven(value: number): number {
  const rounded = Math.round(value);
  return Math.abs(value % 1) === 0.5 ? 2 * Math.round(value / 2) : rounded;
}

/**
 * Shrinks `size` so its long side is at most `maxSide`, keeping the aspect
 * ratio. Mirrors `shrink()` in local-restorer/pipeline.py, including its
 * rounding; a side never rounds down to 0.
 */
export function fitLongSide(size: ImageSize, maxSide: number): ImageSize {
  const side = Math.max(size.width, size.height);
  if (side <= maxSide) return size;
  const ratio = maxSide / side;
  return {
    width: Math.max(1, roundHalfEven(size.width * ratio)),
    height: Math.max(1, roundHalfEven(size.height * ratio)),
  };
}

/** Whether the provider will shrink this photo before processing it. */
export function isInputCapped(
  size: ImageSize,
  maxInputSide?: number | null,
): boolean {
  return (
    maxInputSide != null && Math.max(size.width, size.height) > maxInputSide
  );
}

/**
 * The output size a restoration should have: the provider's input cap first
 * (if any), then the AI upscale factor (#70). Upscaling never compounds: every
 * job starts from the original photo.
 */
export function expectedOutputSize(
  original: ImageSize,
  options: Partial<RestorationOptions>,
  { maxInputSide = null }: { maxInputSide?: number | null } = {},
): ImageSize {
  const input =
    maxInputSide == null ? original : fitLongSide(original, maxInputSide);
  const factor = upscaleFactor(options);
  return { width: input.width * factor, height: input.height * factor };
}

export function megapixels(size: ImageSize): number {
  return (size.width * size.height) / 1_000_000;
}

/** "12.0 MP"; under 1 MP two significant digits, e.g. "0.31 MP". */
export function formatMegapixels(size: ImageSize): string {
  const mp = megapixels(size);
  const text = mp >= 1 ? mp.toFixed(1) : String(Number(mp.toPrecision(2)));
  return `${text} MP`;
}

/** "640 × 480 px". */
export function formatDimensions(size: ImageSize): string {
  return `${size.width} × ${size.height} px`;
}

/** The AI upscaling step, e.g. "Upscale 2×". Not to be confused with zoom. */
export function upscaleLabel(factor: 2 | 4): string {
  return `Upscale ${factor}×`;
}

/** Canvas zoom, which changes only how the photo is shown: "Zoom 200%". */
export function zoomLabel(zoom: number): string {
  return `Zoom ${Math.round(zoom * 100)}%`;
}

/**
 * How much the output's width differs from the original's, measured:
 * "2× larger", "0.33× smaller", or null when equal or unknown.
 */
export function formatSizeChange(
  original: ImageSize,
  output: ImageSize,
): string | null {
  if (original.width <= 0 || output.width === original.width) return null;
  // Two significant digits: 2×, 1.5×, 0.33×, and never 0× for a big shrink.
  const scale = Number((output.width / original.width).toPrecision(2));
  if (scale === 1) return null;
  return `${scale}× ${scale > 1 ? "larger" : "smaller"}`;
}
