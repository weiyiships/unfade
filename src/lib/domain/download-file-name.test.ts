import { describe, expect, it } from "vitest";
import {
  defaultExportBase,
  exportFileName,
  fileNameBase,
  restoredFileName,
} from "./download-file-name";

describe("restoredFileName", () => {
  it.each([
    ["grandma 1952.jpg", "png", "grandma 1952-restored.png"],
    ["grandma 1952.jpg", "jpeg", "grandma 1952-restored.jpg"],
    ["wedding.PNG", "jpeg", "wedding-restored.jpg"],
    ["A.JPEG", "png", "A-restored.png"],
    ["portrait.webp", "png", "portrait-restored.png"],
    ["iphone.HEIC", "jpeg", "iphone-restored.jpg"],
  ] as const)("names %s as a %s download %s", (name, format, expected) => {
    expect(restoredFileName(name, format)).toBe(expected);
  });

  it("keeps dots that aren't an image extension", () => {
    expect(restoredFileName("scan.final.png", "png")).toBe(
      "scan.final-restored.png",
    );
    expect(restoredFileName("my.photo.v2", "png")).toBe(
      "my.photo.v2-restored.png",
    );
  });

  it("adds the suffix to a name with no extension", () => {
    expect(restoredFileName("photo", "jpeg")).toBe("photo-restored.jpg");
  });

  it.each([
    ["../../etc/passwd.jpg", "passwd-restored.png"],
    ["C:\\fakepath\\aunt.jpg", "aunt-restored.png"],
    ["/Users/ada/Pictures/dad.png", "dad-restored.png"],
  ])("drops folders from %s", (name, expected) => {
    expect(restoredFileName(name, "png")).toBe(expected);
  });

  it("removes control characters and line breaks that could break a header", () => {
    const name = restoredFileName("evil\r\nSet-Cookie: x=1\u0000.jpg", "png");

    expect(name).not.toMatch(/[\u0000-\u001f\u007f]/);
    expect(name).toBe("evil Set-Cookie_ x=1-restored.png");
  });

  it("replaces characters that filesystems reject", () => {
    expect(restoredFileName('a"b<c>d|e?f*g:h.jpg', "png")).toBe(
      "a_b_c_d_e_f_g_h-restored.png",
    );
  });

  it("keeps non-ASCII names, apostrophes, and emoji", () => {
    expect(restoredFileName("Oma's Hochzeit ü.jpg", "png")).toBe(
      "Oma's Hochzeit ü-restored.png",
    );
    expect(restoredFileName("家族 👨‍👩‍👧.jpg", "jpeg")).toBe(
      "家族 👨‍👩‍👧-restored.jpg",
    );
  });

  it("collapses runs of spaces and trims spaces and dots at the ends", () => {
    expect(restoredFileName("  ..old   photo..  .jpg", "png")).toBe(
      "old photo-restored.png",
    );
  });

  it("caps a very long name at 100 characters before the suffix", () => {
    const name = restoredFileName(`${"a".repeat(300)}.jpg`, "png");

    expect(name).toBe(`${"a".repeat(100)}-restored.png`);
  });

  it("cuts by characters, never splitting an emoji", () => {
    const name = restoredFileName(`${"😀".repeat(150)}.jpg`, "png");

    expect(Array.from(name.replace("-restored.png", ""))).toHaveLength(100);
    expect(name).not.toMatch(/[\ud800-\udfff](?![\udc00-\udfff])/u);
  });

  it.each(["", "   ", ".jpg", "...", "\u0000\u0001", "///"])(
    "falls back to photo-restored for %j",
    (name) => {
      expect(restoredFileName(name, "png")).toBe("photo-restored.png");
    },
  );
});

describe("fileNameBase", () => {
  it("is the cleaned name without its image extension, or empty", () => {
    expect(fileNameBase("../grandma 1952.jpg")).toBe("grandma 1952");
    expect(fileNameBase("  ..  ")).toBe("");
  });
});

describe("defaultExportBase", () => {
  it("is the default download name without its extension", () => {
    expect(defaultExportBase("grandma 1952.jpg")).toBe("grandma 1952-restored");
    expect(defaultExportBase("")).toBe("photo-restored");
  });
});

describe("exportFileName", () => {
  it("uses the chosen name with the format's extension", () => {
    expect(exportFileName("Wedding 1960", "family.jpg", "png")).toBe(
      "Wedding 1960.png",
    );
    expect(exportFileName("Wedding 1960", "family.jpg", "jpeg")).toBe(
      "Wedding 1960.jpg",
    );
  });

  it("replaces an image extension the user typed, so the format decides", () => {
    expect(exportFileName("wedding.png", "family.jpg", "jpeg")).toBe(
      "wedding.jpg",
    );
    expect(exportFileName("wedding.JPEG", "family.jpg", "png")).toBe(
      "wedding.png",
    );
  });

  it("keeps dots that aren't an image extension", () => {
    expect(exportFileName("scan.v2", "family.jpg", "png")).toBe("scan.v2.png");
  });

  it.each([
    ["../../etc/passwd", "passwd.png"],
    ["..\\..\\Windows\\system32\\evil", "evil.png"],
    ["/tmp/x/../name", "name.png"],
  ])("drops folders and traversal from %j", (name, expected) => {
    expect(exportFileName(name, "family.jpg", "png")).toBe(expected);
  });

  it("removes control characters and line breaks", () => {
    const name = exportFileName(
      "a\r\nSet-Cookie: x\u0000\u007f",
      "f.jpg",
      "png",
    );

    expect(name).not.toMatch(/[\u0000-\u001f\u007f]/);
    expect(name).toBe("a Set-Cookie_ x.png");
  });

  it("replaces characters that filesystems reject", () => {
    expect(exportFileName('a"b<c>d|e?f*g:h', "f.jpg", "png")).toBe(
      "a_b_c_d_e_f_g_h.png",
    );
  });

  it("caps the chosen name at 100 characters", () => {
    expect(exportFileName("b".repeat(300), "f.jpg", "jpeg")).toBe(
      `${"b".repeat(100)}.jpg`,
    );
  });

  it.each([undefined, "", "   ", "..", "///", "\u0000", ".png"])(
    "falls back to the default name for %j",
    (name) => {
      expect(exportFileName(name, "grandma.jpg", "png")).toBe(
        "grandma-restored.png",
      );
    },
  );
});
