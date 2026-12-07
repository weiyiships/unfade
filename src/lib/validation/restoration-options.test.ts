import { describe, expect, it } from "vitest";
import {
  NO_OPTIONS_MESSAGE,
  restorationOptionsSchema,
} from "./restoration-options";

describe("restorationOptionsSchema", () => {
  it("turns general restoration on by default", () => {
    expect(restorationOptionsSchema.parse({})).toEqual({
      restore: true,
      faces: false,
      colorize: false,
    });
  });

  it("accepts upscale factors 2 and 4", () => {
    expect(restorationOptionsSchema.parse({ upscale: 2 }).upscale).toBe(2);
    expect(restorationOptionsSchema.parse({ upscale: 4 }).upscale).toBe(4);
  });

  it("rejects other upscale factors", () => {
    expect(restorationOptionsSchema.safeParse({ upscale: 3 }).success).toBe(
      false,
    );
  });

  it("rejects a selection with no options", () => {
    expect(
      restorationOptionsSchema.safeParse({
        restore: false,
        faces: false,
        colorize: false,
      }).success,
    ).toBe(false);
  });

  it("rejects unknown options", () => {
    expect(restorationOptionsSchema.safeParse({ sharpen: true }).success).toBe(
      false,
    );
  });

  it.each([
    ["a string flag", { faces: "true" }],
    ["a numeric flag", { restore: 1 }],
    ["a null flag", { colorize: null }],
    ["a string upscale factor", { upscale: "2" }],
    ["a null upscale", { upscale: null }],
    ["a zero upscale", { upscale: 0 }],
  ])("rejects %s instead of coercing it", (_label, raw) => {
    expect(restorationOptionsSchema.safeParse(raw).success).toBe(false);
  });

  it("rejects a non-object body", () => {
    for (const raw of [null, "restore", [], 2]) {
      expect(restorationOptionsSchema.safeParse(raw).success).toBe(false);
    }
  });

  it("reports the empty selection at the root with a readable message", () => {
    const result = restorationOptionsSchema.safeParse({ restore: false });
    expect(result.success).toBe(false);
    expect(result.error?.issues).toEqual([
      expect.objectContaining({ path: [], message: NO_OPTIONS_MESSAGE }),
    ]);
  });

  it("accepts upscale on its own with restore turned off", () => {
    expect(
      restorationOptionsSchema.parse({ restore: false, upscale: 4 }),
    ).toEqual({ restore: false, faces: false, colorize: false, upscale: 4 });
  });
});
