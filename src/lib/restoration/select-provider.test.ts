import { describe, expect, it } from "vitest";
import { FakeProvider } from "./fake-provider";
import { ReplicateProvider } from "./replicate-provider";
import { selectProvider } from "./select-provider";

describe("selectProvider", () => {
  it("returns FakeProvider when RESTORATION_PROVIDER=fake", () => {
    expect(selectProvider({ RESTORATION_PROVIDER: "fake" })).toBeInstanceOf(
      FakeProvider,
    );
  });

  it("rejects an unknown provider name", () => {
    expect(() =>
      selectProvider({ RESTORATION_PROVIDER: "midjourney" }),
    ).toThrow(/RESTORATION_PROVIDER/);
  });

  it("returns ReplicateProvider when RESTORATION_PROVIDER=replicate", () => {
    expect(
      selectProvider({
        RESTORATION_PROVIDER: "replicate",
        REPLICATE_API_TOKEN: "r8_test",
      }),
    ).toBeInstanceOf(ReplicateProvider);
  });

  it("defaults to Replicate when RESTORATION_PROVIDER is unset", () => {
    expect(selectProvider({ REPLICATE_API_TOKEN: "r8_test" })).toBeInstanceOf(
      ReplicateProvider,
    );
  });

  it("needs REPLICATE_API_TOKEN for Replicate", () => {
    expect(() => selectProvider({ RESTORATION_PROVIDER: "replicate" })).toThrow(
      /REPLICATE_API_TOKEN is not set/,
    );
  });

  it("doesn't need a Replicate token for the fake provider", () => {
    expect(() =>
      selectProvider({ RESTORATION_PROVIDER: "fake" }),
    ).not.toThrow();
  });

  it("rejects gemini until its adapter exists", () => {
    expect(() => selectProvider({ RESTORATION_PROVIDER: "gemini" })).toThrow(
      /not implemented/,
    );
  });
});
