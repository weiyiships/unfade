import type {
  ProviderStatus,
  RestorationJob,
  RestorationProvider,
} from "./types";

const DEFAULT_PROCESSING_MS = 3_000;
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

  constructor(options: { processingMs?: number; fail?: boolean } = {}) {
    this.processingMs = options.processingMs ?? DEFAULT_PROCESSING_MS;
    this.fail = options.fail ?? false;
  }

  async start(job: RestorationJob): Promise<string> {
    const outcome = this.fail ? "fail" : "ok";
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
}
