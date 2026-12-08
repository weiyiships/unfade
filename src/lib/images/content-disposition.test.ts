import { describe, expect, it } from "vitest";
import { attachmentDisposition } from "./content-disposition";

describe("attachmentDisposition", () => {
  it("names a plain ASCII file both ways", () => {
    expect(attachmentDisposition("grandma 1952-restored.png")).toBe(
      `attachment; filename="grandma 1952-restored.png"; filename*=UTF-8''grandma%201952-restored.png`,
    );
  });

  it("keeps the exact non-ASCII name in filename* with an ASCII fallback", () => {
    expect(attachmentDisposition("Oma's Hochzeit ü-restored.png")).toBe(
      `attachment; filename="Oma's Hochzeit _-restored.png"; filename*=UTF-8''Oma%27s%20Hochzeit%20%C3%BC-restored.png`,
    );
  });

  it("replaces each emoji with one underscore in the fallback", () => {
    expect(attachmentDisposition("😀-restored.jpg")).toBe(
      `attachment; filename="_-restored.jpg"; filename*=UTF-8''%F0%9F%98%80-restored.jpg`,
    );
  });

  it("percent-encodes the characters RFC 5987 doesn't allow bare", () => {
    expect(attachmentDisposition("a(b)*c!-restored.png")).toContain(
      "filename*=UTF-8''a%28b%29%2Ac%21-restored.png",
    );
  });

  it.each([
    ["a quote", 'evil"; filename="x.exe'],
    ["a backslash", "a\\b-restored.png"],
    ["CR and LF", "a\r\nSet-Cookie: x=1-restored.png"],
    ["a NUL byte", "a\u0000b-restored.png"],
  ])("can't be broken out of with %s", (_label, name) => {
    const value = attachmentDisposition(name);

    // A quoted-string with no stray quote, backslash, or control character.
    const fallback = /filename="([^"]*)";/.exec(value)?.[1];
    expect(fallback).toBeDefined();
    expect(fallback).not.toMatch(/["\\\u0000-\u001f\u007f]/);
    expect(value).not.toMatch(/[\r\n\u0000]/);
    // And the platform accepts it as a header value.
    expect(() => new Headers({ "Content-Disposition": value })).not.toThrow();
  });

  it.each([
    "grandma 1952-restored.png",
    "家族 👨‍👩‍👧-restored.jpg",
    "Oma's Hochzeit ü-restored.png",
  ])("is a valid header value for %s", (name) => {
    expect(
      () => new Headers({ "Content-Disposition": attachmentDisposition(name) }),
    ).not.toThrow();
  });
});
