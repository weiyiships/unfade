import { describe, expect, it } from "vitest";
import { FakeProvider } from "./fake-provider";
import { ReplicateProvider } from "./replicate-provider";
import { SelfhostedProvider } from "./selfhosted-provider";
import {
  configuredProviderName,
  selectProvider,
  selectProviderByName,
} from "./select-provider";

describe("selectProvider", () => {
  it("returns FakeProvider when RESTORATION_PROVIDER=fake", () => {
    expect(selectProvider({ RESTORATION_PROVIDER: "fake" })).toBeInstanceOf(
      FakeProvider,
    );
  });

  it.each([
    ["1", "fail"],
    [undefined, "ok"],
    ["0", "ok"],
  ])(
    "with FAKE_PROVIDER_FAIL_EVERY_FIRST=%s, a first attempt's job ends %s",
    async (flag, outcome) => {
      const provider = selectProvider({
        RESTORATION_PROVIDER: "fake",
        FAKE_PROVIDER_FAIL_EVERY_FIRST: flag,
      });
      const id = await provider.start({
        restorationId: "r1",
        imageUrl: "blob://original",
        steps: [{ kind: "restore" }],
        attempt: 1,
        inputSize: { width: 640, height: 480 },
      });
      expect(id.endsWith(`.${outcome}`)).toBe(true);
    },
  );

  it("rejects an unknown provider name", () => {
    expect(() =>
      selectProvider({ RESTORATION_PROVIDER: "midjourney" }),
    ).toThrow(/RESTORATION_PROVIDER/);
  });

  it("returns SelfhostedProvider when RESTORATION_PROVIDER=selfhosted", () => {
    expect(
      selectProvider({
        RESTORATION_PROVIDER: "selfhosted",
        SELFHOSTED_RESTORER_URL: "https://someone-unfade.hf.space",
        SELFHOSTED_RESTORER_TOKEN: "test",
      }),
    ).toBeInstanceOf(SelfhostedProvider);
  });

  it("refuses selfhosted without its URL", () => {
    expect(() =>
      selectProvider({
        RESTORATION_PROVIDER: "selfhosted",
        SELFHOSTED_RESTORER_TOKEN: "test",
      }),
    ).toThrow(/SELFHOSTED_RESTORER_URL/);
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

describe("configuredProviderName and selectProviderByName (#11)", () => {
  it("reads the name from RESTORATION_PROVIDER, defaulting to replicate", () => {
    expect(configuredProviderName({ RESTORATION_PROVIDER: "fake" })).toBe(
      "fake",
    );
    expect(configuredProviderName({})).toBe("replicate");
  });

  it("picks the adapter a job was started with, whatever the env says", () => {
    expect(
      selectProviderByName("fake", { RESTORATION_PROVIDER: "replicate" }),
    ).toBeInstanceOf(FakeProvider);
  });

  it("still needs the token to poll a Replicate job", () => {
    expect(() => selectProviderByName("replicate", {})).toThrow(
      /REPLICATE_API_TOKEN is not set/,
    );
  });
});
