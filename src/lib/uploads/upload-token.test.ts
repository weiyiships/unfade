import { describe, expect, it } from "vitest";
import {
  ALLOWED_UPLOAD_TYPES,
  MAX_UPLOAD_BYTES,
} from "@/lib/domain/upload-validation";
import { tokenOptionsFor } from "./upload-token";

const UUID = "3f2b8c1e-9a4d-4e7f-8b6a-1c2d3e4f5a6b";

describe("tokenOptionsFor", () => {
  it("limits the token to the upload rules' types and 10 MB", () => {
    const result = tokenOptionsFor(`originals/${UUID}.jpg`);

    expect(result).toEqual({
      ok: true,
      options: {
        allowedContentTypes: [...ALLOWED_UPLOAD_TYPES],
        maximumSizeInBytes: MAX_UPLOAD_BYTES,
        addRandomSuffix: false,
      },
    });
  });

  it("is exactly 10 MB, not a rounded figure", () => {
    const result = tokenOptionsFor(`originals/${UUID}.png`);
    expect(result.ok && result.options.maximumSizeInBytes).toBe(10_485_760);
  });

  it("never allows GIF, SVG, or HEIC", () => {
    const result = tokenOptionsFor(`originals/${UUID}.webp`);
    const types = result.ok ? result.options.allowedContentTypes : [];
    expect(types).not.toContain("image/gif");
    expect(types).not.toContain("image/svg+xml");
    expect(types).not.toContain("image/heic");
  });

  it.each([
    `originals/../results/${UUID}.png`,
    "originals/grandma.jpg",
    `originals/${UUID}.gif`,
    `results/${UUID}.png`,
  ])("refuses a token for %s", (pathname) => {
    expect(tokenOptionsFor(pathname)).toEqual({
      ok: false,
      code: "invalid_pathname",
      message: "This upload can't be accepted. Please choose the photo again.",
    });
  });
});
