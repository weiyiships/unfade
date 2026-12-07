import { describe, expect, it } from "vitest";
import canceled from "./fixtures/replicate/canceled.json";
import failed from "./fixtures/replicate/failed.json";
import processing from "./fixtures/replicate/processing.json";
import starting from "./fixtures/replicate/starting.json";
import succeededArray from "./fixtures/replicate/succeeded-array.json";
import succeeded from "./fixtures/replicate/succeeded.json";
import { parseReplicateEnv, predictionSchema } from "./replicate-provider";

const TOKEN = "r8_test_token_not_real";

describe("parseReplicateEnv", () => {
  it("returns the API token", () => {
    expect(parseReplicateEnv({ REPLICATE_API_TOKEN: TOKEN })).toEqual({
      apiToken: TOKEN,
    });
  });

  it.each([undefined, ""])("rejects a missing token (%j)", (value) => {
    expect(() => parseReplicateEnv({ REPLICATE_API_TOKEN: value })).toThrow(
      /REPLICATE_API_TOKEN is not set/,
    );
  });
});

describe("predictionSchema", () => {
  it.each([
    ["starting", starting],
    ["processing", processing],
    ["succeeded", succeeded],
    ["succeeded with array output", succeededArray],
    ["failed", failed],
    ["canceled", canceled],
  ])("accepts a %s prediction", (_name, fixture) => {
    expect(predictionSchema.safeParse(fixture).success).toBe(true);
  });

  it("keeps id, status, and output", () => {
    expect(predictionSchema.parse(succeeded)).toMatchObject({
      id: succeeded.id,
      status: "succeeded",
      output: succeeded.output,
    });
  });

  it("treats a missing output as null", () => {
    const { output: _output, ...rest } = starting;
    expect(predictionSchema.parse(rest).output).toBeNull();
  });

  it("rejects an unknown status", () => {
    expect(
      predictionSchema.safeParse({ ...processing, status: "exploded" }).success,
    ).toBe(false);
  });

  it("rejects a non-https output URL", () => {
    expect(
      predictionSchema.safeParse({
        ...succeeded,
        output: "http://replicate.delivery/x.png",
      }).success,
    ).toBe(false);
  });

  it("rejects a prediction without an id", () => {
    const { id: _id, ...rest } = processing;
    expect(predictionSchema.safeParse(rest).success).toBe(false);
  });
});
