import { describe, expect, it } from "vitest";
import {
  finalizeUploadSchema,
  newUploadPathname,
  uploadPathnameSchema,
} from "./upload";

const UUID = "3f2b8c1e-9a4d-4e7f-8b6a-1c2d3e4f5a6b";

describe("uploadPathnameSchema", () => {
  it.each([
    `originals/${UUID}.jpg`,
    `originals/${UUID}.png`,
    `originals/${UUID}.webp`,
  ])("accepts %s", (pathname) => {
    expect(uploadPathnameSchema.safeParse(pathname).success).toBe(true);
  });

  it.each([
    ["traversal out of originals/", `originals/../results/${UUID}.png`],
    ["another folder", `results/${UUID}.png`],
    ["a nested folder", `originals/x/${UUID}.png`],
    ["a non-UUID name", "originals/grandma.jpg"],
    ["an uppercase UUID", `originals/${UUID.toUpperCase()}.jpg`],
    ["the .jpeg spelling", `originals/${UUID}.jpeg`],
    ["a disallowed extension", `originals/${UUID}.gif`],
    ["a double extension", `originals/${UUID}.jpg.html`],
    ["a leading slash", `/originals/${UUID}.jpg`],
    ["a full URL", `https://x.blob.vercel-storage.com/originals/${UUID}.jpg`],
    ["an empty string", ""],
  ])("rejects %s", (_label, pathname) => {
    expect(uploadPathnameSchema.safeParse(pathname).success).toBe(false);
  });
});

describe("newUploadPathname", () => {
  it.each([
    ["image/jpeg", "jpg"],
    ["image/png", "png"],
    ["image/webp", "webp"],
  ] as const)("names a %s upload originals/<uuid>.%s", (type, ext) => {
    const pathname = newUploadPathname(type);
    expect(pathname).toMatch(new RegExp(`^originals/[0-9a-f-]{36}\\.${ext}$`));
    expect(uploadPathnameSchema.safeParse(pathname).success).toBe(true);
  });

  it("never reuses a pathname", () => {
    expect(newUploadPathname("image/png")).not.toBe(
      newUploadPathname("image/png"),
    );
  });
});

describe("finalizeUploadSchema", () => {
  const valid = {
    pathname: `originals/${UUID}.jpg`,
    fileName: "Grandma 1952.jpg",
    width: 1200,
    height: 800,
  };

  it("accepts a well-formed finalize body", () => {
    expect(finalizeUploadSchema.parse(valid)).toEqual(valid);
  });

  it("trims the file name", () => {
    expect(
      finalizeUploadSchema.parse({ ...valid, fileName: "  a.png  " }).fileName,
    ).toBe("a.png");
  });

  it.each([
    ["an empty file name", { fileName: "" }],
    ["a whitespace-only file name", { fileName: "   " }],
    ["a 256-character file name", { fileName: "a".repeat(256) }],
    ["zero width", { width: 0 }],
    ["a fractional height", { height: 10.5 }],
    ["a width over 20000", { width: 20_001 }],
    ["a string height", { height: "800" }],
    ["a bad pathname", { pathname: "originals/../x.jpg" }],
  ])("rejects %s", (_label, patch) => {
    expect(finalizeUploadSchema.safeParse({ ...valid, ...patch }).success).toBe(
      false,
    );
  });

  it("rejects unknown fields, such as a client-chosen owner", () => {
    expect(
      finalizeUploadSchema.safeParse({ ...valid, userId: UUID }).success,
    ).toBe(false);
  });
});
