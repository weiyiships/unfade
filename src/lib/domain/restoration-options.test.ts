import { describe, expect, it } from "vitest";
import { restorationOptionsSchema } from "@/lib/validation/restoration-options";
import {
  describeOptions,
  OPTION_DESCRIPTIONS,
  orderOptions,
  pipelineSummary,
} from "./restoration-options";

describe("orderOptions", () => {
  it("orders options restore → faces → colorize → upscale", () => {
    expect(
      orderOptions({ upscale: 4, colorize: true, faces: true, restore: true }),
    ).toEqual([
      { kind: "restore" },
      { kind: "faces" },
      { kind: "colorize" },
      { kind: "upscale", factor: 4 },
    ]);
  });

  it("keeps the fixed order when only some options are chosen", () => {
    expect(
      orderOptions({ upscale: 2, restore: false, colorize: true }),
    ).toEqual([{ kind: "colorize" }, { kind: "upscale", factor: 2 }]);
  });

  it("returns only restore for a single option", () => {
    expect(orderOptions({ restore: true })).toEqual([{ kind: "restore" }]);
  });

  describe("general restoration on by default (#30, FR-2)", () => {
    it("includes restore when restore isn't given", () => {
      expect(orderOptions({ faces: true })).toEqual([
        { kind: "restore" },
        { kind: "faces" },
      ]);
    });

    it("returns only restore for empty options", () => {
      expect(orderOptions({})).toEqual([{ kind: "restore" }]);
    });

    it("drops restore only when restore is explicitly false", () => {
      expect(orderOptions({ restore: false, faces: true })).toEqual([
        { kind: "faces" },
      ]);
    });

    it("agrees with the schema default", () => {
      const raw = { colorize: true, upscale: 2 } as const;
      expect(orderOptions(raw)).toEqual(
        orderOptions(restorationOptionsSchema.parse(raw)),
      );
    });
  });
});

describe("OPTION_DESCRIPTIONS", () => {
  it("has a one-line description for every option", () => {
    for (const kind of ["restore", "faces", "colorize", "upscale"] as const) {
      expect(OPTION_DESCRIPTIONS[kind]).toMatch(/^[^\n]{10,120}$/);
    }
  });
});

describe("describeOptions (#16)", () => {
  it("labels every chosen option in pipeline order, with the upscale factor", () => {
    expect(
      describeOptions({
        upscale: 4,
        colorize: true,
        faces: true,
        restore: true,
      }),
    ).toEqual([
      "General restoration",
      "Face enhancement",
      "Colorization",
      "Upscale 4×",
    ]);
  });

  it("leaves out options that weren't chosen", () => {
    expect(
      describeOptions({
        restore: false,
        faces: false,
        colorize: true,
        upscale: 2,
      }),
    ).toEqual(["Colorization", "Upscale 2×"]);
  });

  it("describes the defaults as general restoration only", () => {
    expect(describeOptions(restorationOptionsSchema.parse({}))).toEqual([
      "General restoration",
    ]);
  });
});

describe("pipelineSummary (#72)", () => {
  it("names the active steps in the fixed order with short labels", () => {
    expect(pipelineSummary({ upscale: 2, faces: true, restore: true })).toBe(
      "Restore → Faces → Upscale 2×",
    );
    expect(
      pipelineSummary({
        restore: true,
        faces: true,
        colorize: true,
        upscale: 4,
      }),
    ).toBe("Restore → Faces → Colorize → Upscale 4×");
  });

  it("applies the schema defaults: empty options mean restore only", () => {
    expect(pipelineSummary({})).toBe("Restore");
  });

  it("returns null when no step is on", () => {
    expect(pipelineSummary({ restore: false })).toBeNull();
  });
});
