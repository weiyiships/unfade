import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeProvider } from "./fake-provider";
import type { RestorationJob } from "./types";

const job: RestorationJob = {
  restorationId: "r1",
  imageUrl: "blob://original",
  steps: [{ kind: "restore" }],
  attempt: 1,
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
    expect(id).toBe(`fake-r1.${START.getTime()}.3000.ok`);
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
      outputUrl: "https://fake.provider.test/fake-r1.png",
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
        outputUrl: "https://fake.provider.test/fake-r1.png",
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

describe("FakeProvider.fetchOutput (#11)", () => {
  it("returns a PNG for its own output URL", async () => {
    const output = await new FakeProvider().fetchOutput(
      "https://fake.provider.test/fake-r1.png",
    );
    const bytes = new Uint8Array(await new Response(output.body).arrayBuffer());

    expect(output.contentType).toBe("image/png");
    expect([...bytes.slice(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });

  it("refuses any other URL as a non-retryable error", async () => {
    await expect(
      new FakeProvider().fetchOutput("https://evil.example/x.png"),
    ).rejects.toMatchObject({ retryable: false });
  });
});
