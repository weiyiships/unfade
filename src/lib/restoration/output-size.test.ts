import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PROVIDER_NAMES } from "./provider-names";
import {
  configuredOutputSizeRules,
  outputSizeRules,
  SELFHOSTED_MAX_INPUT_SIDE,
} from "./output-size";

const pipelinePy = () =>
  readFileSync(
    join(__dirname, "..", "..", "..", "local-restorer", "pipeline.py"),
    "utf8",
  );

describe("output size rules per provider (#70)", () => {
  it("matches the self-hosted restorer's MAX_SIDE, so the two can't drift", () => {
    const match = /^MAX_SIDE = (\d+)$/m.exec(pipelinePy());
    expect(match?.[1]).toBe(String(SELFHOSTED_MAX_INPUT_SIDE));
    expect(SELFHOSTED_MAX_INPUT_SIDE).toBe(1280);
  });

  it("caps self-hosted inputs and treats its size as exact", () => {
    expect(outputSizeRules("selfhosted")).toEqual({
      maxInputSide: 1280,
      exact: true,
    });
  });

  it("has no cap for the fake, whose output is exactly input × factor", () => {
    expect(outputSizeRules("fake")).toEqual({
      maxInputSide: null,
      exact: true,
    });
  });

  it("doesn't claim an exact size for providers it hasn't verified", () => {
    expect(outputSizeRules("replicate")).toEqual({
      maxInputSide: null,
      exact: false,
    });
    expect(outputSizeRules("gemini")).toEqual({
      maxInputSide: null,
      exact: false,
    });
  });

  it("has rules for every provider", () => {
    for (const name of PROVIDER_NAMES) {
      expect(outputSizeRules(name)).toBeDefined();
    }
  });

  it("reads the configured provider, Replicate by default", () => {
    expect(
      configuredOutputSizeRules({ RESTORATION_PROVIDER: "selfhosted" }),
    ).toEqual({ maxInputSide: 1280, exact: true });
    expect(configuredOutputSizeRules({})).toEqual({
      maxInputSide: null,
      exact: false,
    });
  });

  it("falls back to unknown rules instead of throwing for a bad provider name", () => {
    expect(configuredOutputSizeRules({ RESTORATION_PROVIDER: "nope" })).toEqual(
      { maxInputSide: null, exact: false },
    );
  });
});
