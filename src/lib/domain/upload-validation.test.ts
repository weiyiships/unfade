import { describe, expect, it } from "vitest";
import {
  detectImageType,
  IMAGE_SIGNATURE_BYTES,
  MAX_UPLOAD_BYTES,
  validateUpload,
} from "./upload-validation";

const MB = 1024 * 1024;

describe("validateUpload", () => {
  it.each(["image/jpeg", "image/png", "image/webp"])(
    "accepts %s",
    (contentType) => {
      expect(validateUpload({ contentType, size: 2 * MB })).toEqual({
        ok: true,
      });
    },
  );

  it("allows files exactly 10 MB", () => {
    expect(MAX_UPLOAD_BYTES).toBe(10 * MB);
    expect(validateUpload({ contentType: "image/png", size: 10 * MB }).ok).toBe(
      true,
    );
  });

  it("rejects files over 10 MB with a clear error", () => {
    expect(
      validateUpload({ contentType: "image/png", size: 10 * MB + 1 }),
    ).toEqual({
      ok: false,
      code: "file_too_large",
      message: "This photo is over the 10 MB limit. Choose a smaller photo.",
    });
  });

  it.each(["image/gif", "image/heic", "application/pdf", ""])(
    "rejects type %j",
    (contentType) => {
      expect(validateUpload({ contentType, size: MB })).toEqual({
        ok: false,
        code: "unsupported_type",
        message:
          "This file type isn't supported. Choose a JPEG, PNG, or WebP photo.",
      });
    },
  );

  it("rejects empty files", () => {
    expect(
      validateUpload({ contentType: "image/jpeg", size: 0 }),
    ).toMatchObject({
      ok: false,
      code: "empty_file",
      message: "This file is empty. Choose another photo.",
    });
  });
});

describe("detectImageType", () => {
  const bytes = (...values: number[]) => new Uint8Array(values);
  const ascii = (text: string) => new TextEncoder().encode(text);
  const concat = (...parts: Uint8Array[]) =>
    new Uint8Array(parts.flatMap((part) => [...part]));

  it("needs at most the first 12 bytes", () => {
    expect(IMAGE_SIGNATURE_BYTES).toBe(12);
  });

  it.each([
    ["JPEG", bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0x10), "image/jpeg"],
    ["JPEG (EXIF)", bytes(0xff, 0xd8, 0xff, 0xe1), "image/jpeg"],
    [
      "PNG",
      bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d),
      "image/png",
    ],
    [
      "WebP",
      concat(ascii("RIFF"), bytes(0x24, 0, 0, 0), ascii("WEBP")),
      "image/webp",
    ],
  ])("recognizes a %s signature", (_label, head, type) => {
    expect(detectImageType(head)).toBe(type);
  });

  it.each([
    ["HTML", ascii("<!doctype html><script>")],
    ["GIF", ascii("GIF89a\u0001\u0000")],
    [
      "a RIFF file that isn't WebP (WAV)",
      concat(ascii("RIFF"), bytes(0, 0, 0, 0), ascii("WAVE")),
    ],
    ["a PNG signature cut short", bytes(0x89, 0x50, 0x4e, 0x47)],
    ["a WebP header cut short", ascii("RIFF\u0000\u0000")],
    ["JPEG's first two bytes only", bytes(0xff, 0xd8)],
    ["nothing", bytes()],
  ])("recognizes nothing in %s", (_label, head) => {
    expect(detectImageType(head)).toBeNull();
  });
});
