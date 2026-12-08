import { describe, expect, it } from "vitest";
import {
  DOWNLOAD_FORMATS,
  downloadFormatSchema,
  downloadQuerySchema,
} from "./download";

describe("download format schema", () => {
  it("offers exactly PNG and JPEG (PRD FR-5)", () => {
    expect(DOWNLOAD_FORMATS).toEqual(["png", "jpeg"]);
  });

  it.each(["png", "jpeg"])("accepts %s", (format) => {
    expect(downloadQuerySchema.parse({ format })).toEqual({ format });
  });

  it.each([
    ["a missing format", {}],
    ["WebP", { format: "webp" }],
    ["the jpg spelling", { format: "jpg" }],
    ["uppercase", { format: "PNG" }],
    ["an empty string", { format: "" }],
    ["a repeated parameter", { format: ["png", "jpeg"] }],
  ])("rejects %s", (_label, query) => {
    expect(downloadQuerySchema.safeParse(query).success).toBe(false);
  });

  it("exposes the format on its own for the UI links", () => {
    expect(downloadFormatSchema.options).toEqual(["png", "jpeg"]);
  });
});
