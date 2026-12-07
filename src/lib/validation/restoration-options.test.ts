import { describe, expect, it } from "vitest";
import { restorationOptionsSchema } from "./restoration-options";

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
});
