import {
  chwToRgba,
  evenSize,
  MAX_INPUT_SIDE,
  planTiles,
  rgbaToChw,
  SCALE,
} from "./tiles";

/**
 * Upscales an image 2x in this browser tab with Real-ESRGAN x2plus
 * (onnxruntime-web: WebGPU when available, else WASM). Nothing leaves the
 * device: the image is read from our own owner-checked route and the result
 * stays a local Blob. Browser-only; imported lazily by BrowserUpscaleButton.
 */

export class UpscaleTooLargeError extends Error {
  constructor() {
    super(
      `Images up to ${MAX_INPUT_SIDE} px on the long side can be upscaled.`,
    );
    this.name = "UpscaleTooLargeError";
  }
}

type Ort = typeof import("onnxruntime-web");
type Session = import("onnxruntime-web").InferenceSession;

let sessionPromise: Promise<{ ort: Ort; session: Session }> | null = null;

async function loadSession(modelUrl: string) {
  sessionPromise ??= (async () => {
    // The WebGPU build also falls back to WASM.
    const ort = (await import("onnxruntime-web/webgpu")) as unknown as Ort;
    // Next.js doesn't serve the package's .wasm files, so load the matching
    // version from the jsDelivr CDN.
    ort.env.wasm.wasmPaths = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ort.env.versions.web}/dist/`;
    const executionProviders =
      "gpu" in navigator ? ["webgpu", "wasm"] : ["wasm"];
    const session = await ort.InferenceSession.create(modelUrl, {
      executionProviders,
      // 3 = errors only: its "some nodes run on CPU" warnings are expected.
      logSeverityLevel: 3,
    });
    return { ort, session };
  })().catch((error: unknown) => {
    // Let the next click try again.
    sessionPromise = null;
    throw error;
  });
  return sessionPromise;
}

async function loadImage(src: string): Promise<ImageBitmap> {
  const response = await fetch(src, { credentials: "same-origin" });
  if (!response.ok) throw new Error(`Image request failed: ${response.status}`);
  return createImageBitmap(await response.blob());
}

/** The image on a canvas padded to even size, repeating its last row and column. */
function evenCanvas(image: ImageBitmap) {
  const width = evenSize(image.width);
  const height = evenSize(image.height);
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("No 2D canvas");
  ctx.drawImage(image, 0, 0);
  const { width: w, height: h } = image;
  if (width > w) ctx.drawImage(image, w - 1, 0, 1, h, w, 0, 1, h);
  if (height > h) ctx.drawImage(canvas, 0, h - 1, width, 1, 0, h, width, 1);
  return { ctx, width, height };
}

export async function upscaleInBrowser(options: {
  src: string;
  modelUrl: string;
  onProgress?: (fraction: number) => void;
}): Promise<Blob> {
  const image = await loadImage(options.src);
  if (Math.max(image.width, image.height) > MAX_INPUT_SIDE) {
    image.close();
    throw new UpscaleTooLargeError();
  }
  const { ort, session } = await loadSession(options.modelUrl);
  const { ctx, width, height } = evenCanvas(image);
  const out = new OffscreenCanvas(image.width * SCALE, image.height * SCALE);
  const outCtx = out.getContext("2d");
  if (!outCtx) throw new Error("No 2D canvas");
  image.close();

  const tiles = planTiles(width, height);
  for (const [index, { input, core }] of tiles.entries()) {
    const pixels = ctx.getImageData(
      input.x,
      input.y,
      input.width,
      input.height,
    );
    const tensor = new ort.Tensor(
      "float32",
      rgbaToChw(pixels.data, input.width, input.height),
      [1, 3, input.height, input.width],
    );
    const result = await session.run({ [session.inputNames[0]]: tensor });
    const output = result[session.outputNames[0]];
    const data = (await output.getData()) as Float32Array;
    const rgba = chwToRgba(data, input.width * SCALE, input.height * SCALE, {
      x: (core.x - input.x) * SCALE,
      y: (core.y - input.y) * SCALE,
      width: core.width * SCALE,
      height: core.height * SCALE,
    });
    tensor.dispose();
    output.dispose();
    outCtx.putImageData(
      new ImageData(rgba, core.width * SCALE, core.height * SCALE),
      core.x * SCALE,
      core.y * SCALE,
    );
    options.onProgress?.((index + 1) / tiles.length);
  }
  // The even padding falls outside `out`, so it is dropped here.
  return out.convertToBlob({ type: "image/png" });
}
