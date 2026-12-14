import { describe, expect, it } from "vitest";
import {
  DOWNLOAD_FORMATS,
  downloadFormatSchema,
  downloadQuerySchema,
  JPEG_QUALITY,
  MAX_EXPORT_NAME_LENGTH,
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

describe("download name (#74)", () => {
  it("passes a name through for the server to clean", () => {
    // Cleaning (folders, control and reserved characters) is the domain's
    // job, so the same rules name the default and the chosen file.
    expect(
      downloadQuerySchema.parse({ format: "png", name: "../a\r\nb" }),
    ).toEqual({ format: "png", name: "../a\r\nb" });
  });

  it("accepts a name at the length limit and rejects a longer one", () => {
    const at = "a".repeat(MAX_EXPORT_NAME_LENGTH);

    expect(
      downloadQuerySchema.safeParse({ format: "png", name: at }).success,
    ).toBe(true);
    expect(
      downloadQuerySchema.safeParse({ format: "png", name: `${at}a` }).success,
    ).toBe(false);
  });

  it("rejects a repeated name", () => {
    expect(
      downloadQuerySchema.safeParse({ format: "png", name: ["a", "b"] })
        .success,
    ).toBe(false);
  });
});

describe("JPEG quality (#74)", () => {
  it("is 60 to 100, defaulting to the server's 95", () => {
    expect(JPEG_QUALITY).toEqual({ min: 60, max: 100, default: 95 });
  });

  it.each([
    ["60", 60],
    ["85", 85],
    ["100", 100],
  ])("accepts %s for a JPEG", (quality, expected) => {
    expect(downloadQuerySchema.parse({ format: "jpeg", quality })).toEqual({
      format: "jpeg",
      quality: expected,
    });
  });

  it.each(["59", "101", "0", "", "85.5", "8e1", " 85", "-90", "abc", "0085"])(
    "rejects %j",
    (quality) => {
      expect(
        downloadQuerySchema.safeParse({ format: "jpeg", quality }).success,
      ).toBe(false);
    },
  );

  it("rejects a repeated quality", () => {
    expect(
      downloadQuerySchema.safeParse({ format: "jpeg", quality: ["80", "90"] })
        .success,
    ).toBe(false);
  });

  it("rejects a quality for PNG, which is lossless", () => {
    const result = downloadQuerySchema.safeParse({
      format: "png",
      quality: "80",
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["quality"]);
  });
});
