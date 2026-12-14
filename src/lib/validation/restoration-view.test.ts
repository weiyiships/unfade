import { describe, expect, it } from "vitest";
import { restorationViewSchema } from "./restoration-view";

const base = {
  id: "r1",
  status: "processing",
  error: null,
  resultImageUrl: null,
};

describe("restorationViewSchema steps (#73)", () => {
  it("accepts per-step status for each selected step", () => {
    const view = {
      ...base,
      steps: [
        { kind: "restore", status: "completed" },
        { kind: "faces", status: "processing" },
        { kind: "upscale", factor: 4, status: "queued" },
      ],
    };
    expect(restorationViewSchema.parse(view)).toEqual(view);
  });

  it("accepts null when the provider has no per-step status", () => {
    expect(restorationViewSchema.parse({ ...base, steps: null }).steps).toBe(
      null,
    );
  });

  it.each([
    ["an unknown status", [{ kind: "restore", status: "running" }]],
    ["an unknown step", [{ kind: "sharpen", status: "queued" }]],
    ["an upscale without its factor", [{ kind: "upscale", status: "queued" }]],
    ["a bad factor", [{ kind: "upscale", factor: 3, status: "queued" }]],
    ["a progress number", [{ kind: "restore", status: "queued", percent: 40 }]],
  ])("rejects %s", (_, steps) => {
    expect(restorationViewSchema.safeParse({ ...base, steps }).success).toBe(
      false,
    );
  });

  it("requires the field, so a server without it is noticed", () => {
    expect(restorationViewSchema.safeParse(base).success).toBe(false);
  });
});
