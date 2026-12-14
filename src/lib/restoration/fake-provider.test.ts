import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeProvider } from "./fake-provider";
import type { RestorationJob } from "./types";

const job: RestorationJob = {
  restorationId: "r1",
  imageUrl: "blob://original",
  steps: [{ kind: "restore" }],
  attempt: 1,
  inputSize: { width: 30, height: 20 },
};

const START = new Date("2026-01-01T00:00:00Z");

describe("FakeProvider", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(START);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns a deterministic provider job id", async () => {
    const id = await new FakeProvider().start(job);
    expect(id).toBe(`fake-r1.${START.getTime()}.3000.30x20.ok`);
    expect(await new FakeProvider().start(job)).toBe(id);
  });

  it("reports processing first, then succeeded with an output URL", async () => {
    const provider = new FakeProvider({ processingMs: 1_000 });
    const id = await provider.start(job);
    expect(await provider.getStatus(id)).toEqual({ status: "processing" });
    vi.advanceTimersByTime(999);
    expect(await provider.getStatus(id)).toEqual({ status: "processing" });
    vi.advanceTimersByTime(1);
    expect(await provider.getStatus(id)).toEqual({
      status: "succeeded",
      outputUrl: "https://fake.provider.test/fake-r1.30x20.png",
    });
  });

  it("can be configured to fail for error-path tests", async () => {
    const provider = new FakeProvider({ processingMs: 0, fail: true });
    const id = await provider.start(job);
    expect(await provider.getStatus(id)).toEqual({
      status: "failed",
      error: "Fake failure",
    });
  });

  describe("failFirstAttempt (e2e retry path, #20)", () => {
    it("fails a photo's first restoration", async () => {
      const provider = new FakeProvider({
        processingMs: 0,
        failFirstAttempt: true,
      });
      const id = await provider.start({ ...job, attempt: 1 });
      expect(await provider.getStatus(id)).toEqual({
        status: "failed",
        error: "Fake failure",
      });
    });

    it("lets the retry succeed", async () => {
      const provider = new FakeProvider({
        processingMs: 0,
        failFirstAttempt: true,
      });
      const id = await provider.start({ ...job, attempt: 2 });
      expect(await provider.getStatus(id)).toMatchObject({
        status: "succeeded",
      });
    });

    it("is off by default", async () => {
      const provider = new FakeProvider({ processingMs: 0 });
      const id = await provider.start({ ...job, attempt: 1 });
      expect(await provider.getStatus(id)).toMatchObject({
        status: "succeeded",
      });
    });
  });

  it("reports failed for an unknown job id", async () => {
    expect(await new FakeProvider().getStatus("nope")).toMatchObject({
      status: "failed",
    });
  });

  describe("across instances (#29)", () => {
    it("polls a job started on another instance to succeeded", async () => {
      const id = await new FakeProvider().start(job);
      const poller = new FakeProvider();

      expect(await poller.getStatus(id)).toEqual({ status: "processing" });
      vi.advanceTimersByTime(60_000);
      expect(await new FakeProvider().getStatus(id)).toEqual({
        status: "succeeded",
        outputUrl: "https://fake.provider.test/fake-r1.30x20.png",
      });
    });

    it("keeps the failure mode when polled on another instance", async () => {
      const id = await new FakeProvider({ fail: true }).start(job);
      vi.advanceTimersByTime(60_000);
      expect(await new FakeProvider().getStatus(id)).toEqual({
        status: "failed",
        error: "Fake failure",
      });
    });

    it("gives the same answer to repeated polls at the same time", async () => {
      const id = await new FakeProvider().start(job);
      const poller = new FakeProvider();
      expect(await poller.getStatus(id)).toEqual(await poller.getStatus(id));
    });
  });
});

async function outputSize(provider: FakeProvider, start: RestorationJob) {
  const status = await provider.getStatus(await provider.start(start));
  if (status.status !== "succeeded") throw new Error(status.status);
  const output = await provider.fetchOutput(status.outputUrl);
  const bytes = Buffer.from(await new Response(output.body).arrayBuffer());
  const { width, height, format } = await sharp(bytes).metadata();
  return { width, height, format };
}

describe("FakeProvider.fetchOutput (#11)", () => {
  it("returns a PNG for its own output URL", async () => {
    const output = await new FakeProvider().fetchOutput(
      "https://fake.provider.test/fake-r1.30x20.png",
    );
    const bytes = new Uint8Array(await new Response(output.body).arrayBuffer());

    expect(output.contentType).toBe("image/png");
    expect([...bytes.slice(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });

  describe("output size follows the input and the upscale factor (#70)", () => {
    const provider = new FakeProvider({ processingMs: 0 });

    it("keeps the input size without upscaling", async () => {
      expect(await outputSize(provider, job)).toEqual({
        width: 30,
        height: 20,
        format: "png",
      });
    });

    it.each([
      [2, 60, 40],
      [4, 120, 80],
    ] as const)(
      "multiplies both sides by %i",
      async (factor, width, height) => {
        expect(
          await outputSize(provider, {
            ...job,
            steps: [{ kind: "restore" }, { kind: "upscale", factor }],
          }),
        ).toEqual({ width, height, format: "png" });
      },
    );
  });

  it.each([
    "https://evil.example/x.png",
    "https://fake.provider.test/fake-r1.png",
    "https://fake.provider.test/fake-r1.0x20.png",
    "https://fake.provider.test/fake-r1.30000x30000.png",
  ])("refuses %s as a non-retryable error", async (url) => {
    await expect(new FakeProvider().fetchOutput(url)).rejects.toMatchObject({
      retryable: false,
    });
  });
});
