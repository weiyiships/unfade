import { ProviderError } from "./provider-error";
import type {
  ProviderOutput,
  ProviderStatus,
  RestorationJob,
  RestorationProvider,
} from "./types";

const DEFAULT_PROCESSING_MS = 3_000;
const OUTPUT_URL_PATTERN = /^https:\/\/fake\.provider\.test\/fake-[^/]+\.png$/;
// A 1x1 transparent PNG, so tests and e2e get a real image.
const ONE_PIXEL_PNG = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  ),
  (c) => c.charCodeAt(0),
);
const JOB_ID_PATTERN = /^(fake-.+)\.(\d+)\.(\d+)\.(ok|fail)$/;

/**
 * Deterministic stand-in for a real provider, for tests and e2e.
 *
 * Stateless: everything `getStatus` needs (start time, processing window,
 * failure mode) is encoded in the provider job id, so a job started in one
 * request can be polled from any instance, process, or function (#29).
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
    return `fake-${job.restorationId}.${Date.now()}.${this.processingMs}.${outcome}`;
  }

  async getStatus(providerJobId: string): Promise<ProviderStatus> {
    const match = JOB_ID_PATTERN.exec(providerJobId);
    if (!match) return { status: "failed", error: "Unknown job" };
    const [, name, startedAt, processingMs, outcome] = match;
    if (Date.now() - Number(startedAt) < Number(processingMs)) {
      return { status: "processing" };
    }
    if (outcome === "fail") return { status: "failed", error: "Fake failure" };
    return {
      status: "succeeded",
      outputUrl: `https://fake.provider.test/${name}.png`,
    };
  }

  async fetchOutput(outputUrl: string): Promise<ProviderOutput> {
    if (!OUTPUT_URL_PATTERN.test(outputUrl)) {
      throw new ProviderError("Unexpected output URL", { retryable: false });
    }
    return {
      body: new Blob([ONE_PIXEL_PNG]).stream(),
      contentType: "image/png",
    };
  }
}
