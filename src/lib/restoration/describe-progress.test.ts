import { describe, expect, it } from "vitest";
import { describeProviderProgress } from "./describe-progress";

describe("describeProviderProgress (#73)", () => {
  it("reads a Replicate job id", () => {
    expect(
      describeProviderProgress("replicate", "replicate:abc123:faces,upscale-4"),
    ).toEqual({ remainingSteps: 2 });
  });

  it.each(["fake", "selfhosted", "gemini"] as const)(
    "reports nothing per step for %s",
    (provider) => {
      expect(
        describeProviderProgress(provider, `${provider}:abc123:faces`),
      ).toBeNull();
    },
  );

  it("reports nothing before the job has a provider job id", () => {
    expect(describeProviderProgress("replicate", null)).toBeNull();
    expect(describeProviderProgress(null, "replicate:abc123:")).toBeNull();
  });
});
