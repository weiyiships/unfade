import { describe, expect, it } from "vitest";
import { PIPELINE_ORDER } from "@/lib/domain/restoration-options";
import { REPLICATE_MODELS } from "./replicate-models";

const IMAGE = "https://blob.test/original.png";

describe("REPLICATE_MODELS", () => {
  it("has a model for every pipeline step", () => {
    expect(Object.keys(REPLICATE_MODELS).sort()).toEqual(
      [...PIPELINE_ORDER].sort(),
    );
  });

  it.each(PIPELINE_ORDER)(
    "pins %s to an owner/name:<64-char version id>",
    (kind) => {
      expect(REPLICATE_MODELS[kind].version).toMatch(
        /^[a-z0-9-]+\/[a-z0-9-]+:[0-9a-f]{64}$/,
      );
    },
  );

  it.each(PIPELINE_ORDER)("passes the image URL into the %s input", (kind) => {
    const step = kind === "upscale" ? { kind, factor: 2 as const } : { kind };
    expect(
      Object.values(REPLICATE_MODELS[kind].buildInput(IMAGE, step)),
    ).toContain(IMAGE);
  });

  it.each([2, 4] as const)("passes upscale factor %i", (factor) => {
    expect(
      REPLICATE_MODELS.upscale.buildInput(IMAGE, { kind: "upscale", factor }),
    ).toMatchObject({ scale: factor });
  });
});
