import sharp from "sharp";
import {
  expectedOutputSize,
  type ImageSize,
} from "@/lib/domain/image-dimensions";
import { ProviderError } from "./provider-error";
import type {
  ProviderOutput,
  ProviderStatus,
  RestorationJob,
  RestorationProvider,
} from "./types";

const DEFAULT_PROCESSING_MS = 3_000;
// Job id: `fake-<restorationId>.<startedAt>.<processingMs>.<W>x<H>.<ok|fail>`,
// where W x H is the output size.
const JOB_ID_PATTERN = /^(fake-.+)\.(\d+)\.(\d+)\.(\d+x\d+)\.(ok|fail)$/;
// Output URL: `https://fake.provider.test/fake-<restorationId>.<W>x<H>.png`.
const OUTPUT_URL_PATTERN =
  /^https:\/\/fake\.provider\.test\/fake-[^/]+\.(\d+)x(\d+)\.png$/;
// Keeps a fake output small enough to encode quickly in tests and e2e.
const MAX_OUTPUT_PIXELS = 100_000_000;

/**
 * Deterministic stand-in for a real provider, for tests and e2e.
 *
 * Stateless: everything `getStatus` needs (start time, processing window,
 * output size, failure mode) is encoded in the provider job id, so a job
 * started in one request can be polled from any instance, process, or
 * function (#29). The output is a plain PNG of the input's size times the
 * upscale factor (#70), with no input cap.
 */
export class FakeProvider implements RestorationProvider {
  private readonly processingMs: number;
  private readonly fail: boolean;
  private readonly failFirstAttempt: boolean;

  /**
   * `fail` fails every job. `failFirstAttempt` fails only each photo's first
   * restoration, so the e2e retry path (#20) sees a failure, then a success.
   */
  constructor(
    options: {
      processingMs?: number;
      fail?: boolean;
      failFirstAttempt?: boolean;
    } = {},
  ) {
    this.processingMs = options.processingMs ?? DEFAULT_PROCESSING_MS;
    this.fail = options.fail ?? false;
    this.failFirstAttempt = options.failFirstAttempt ?? false;
  }

  async start(job: RestorationJob): Promise<string> {
    const fails = this.fail || (this.failFirstAttempt && job.attempt === 1);
    const outcome = fails ? "fail" : "ok";
    const upscale = job.steps.find((step) => step.kind === "upscale");
    const size = expectedOutputSize(job.inputSize, {
      upscale: upscale?.kind === "upscale" ? upscale.factor : undefined,
    });
    return `fake-${job.restorationId}.${Date.now()}.${this.processingMs}.${size.width}x${size.height}.${outcome}`;
  }

  async getStatus(providerJobId: string): Promise<ProviderStatus> {
    const match = JOB_ID_PATTERN.exec(providerJobId);
    if (!match) return { status: "failed", error: "Unknown job" };
    const [, name, startedAt, processingMs, size, outcome] = match;
    if (Date.now() - Number(startedAt) < Number(processingMs)) {
      return { status: "processing" };
    }
    if (outcome === "fail") return { status: "failed", error: "Fake failure" };
    return {
      status: "succeeded",
      outputUrl: `https://fake.provider.test/${name}.${size}.png`,
    };
  }

  async fetchOutput(outputUrl: string): Promise<ProviderOutput> {
    const size = outputSizeOf(outputUrl);
    if (!size) {
      throw new ProviderError("Unexpected output URL", { retryable: false });
    }
    const png = await sharp({
      create: { ...size, channels: 3, background: { r: 128, g: 128, b: 128 } },
    })
      .png()
      .toBuffer();
    return {
      body: new Blob([new Uint8Array(png)]).stream(),
      contentType: "image/png",
    };
  }
}

function outputSizeOf(outputUrl: string): ImageSize | null {
  const match = OUTPUT_URL_PATTERN.exec(outputUrl);
  if (!match) return null;
  const width = Number(match[1]);
  const height = Number(match[2]);
  const valid = width > 0 && height > 0 && width * height <= MAX_OUTPUT_PIXELS;
  return valid ? { width, height } : null;
}
