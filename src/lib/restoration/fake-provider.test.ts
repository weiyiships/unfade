import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeProvider } from "./fake-provider";
import type { RestorationJob } from "./types";

const job: RestorationJob = {
  restorationId: "r1",
  imageUrl: "blob://original",
  steps: [{ kind: "restore" }],
};

describe("FakeProvider", () => {
  it("returns a deterministic provider job id", async () => {
    const provider = new FakeProvider();
    expect(await provider.start(job)).toBe("fake-r1");
    expect(await new FakeProvider().start(job)).toBe("fake-r1");
  });

  it("reports processing first, then succeeded with an output URL", async () => {
    const provider = new FakeProvider({ pollsUntilDone: 1 });
    const id = await provider.start(job);
    expect(await provider.getStatus(id)).toEqual({ status: "processing" });
    expect(await provider.getStatus(id)).toEqual({
      status: "succeeded",
      outputUrl: "https://fake.provider.test/fake-r1.png",
    });
  });

  it("can be configured to fail for error-path tests", async () => {
    const provider = new FakeProvider({ pollsUntilDone: 0, fail: true });
    const id = await provider.start(job);
    expect(await provider.getStatus(id)).toEqual({
      status: "failed",
      error: "Fake failure",
    });
  });

  it("reports failed for an unknown job id", async () => {
    expect(await new FakeProvider().getStatus("nope")).toMatchObject({
      status: "failed",
    });
  });

  describe("across instances (#29)", () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    });
    afterEach(() => {
      vi.useRealTimers();
    });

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
