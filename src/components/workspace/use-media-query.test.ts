// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { installMatchMedia } from "@/test/match-media";
import { useMediaQuery } from "./use-media-query";

const original = window.matchMedia;
afterEach(() => {
  window.matchMedia = original;
});

describe("useMediaQuery (#77)", () => {
  it("is null where the browser can't tell (no matchMedia)", () => {
    // jsdom has no matchMedia, like the server.
    Reflect.deleteProperty(window, "matchMedia");

    const { result } = renderHook(() => useMediaQuery("(min-width: 64rem)"));

    expect(result.current).toBeNull();
  });

  it("reports whether the query matches, and follows changes", () => {
    const media = installMatchMedia(false);

    const { result } = renderHook(() => useMediaQuery("(min-width: 64rem)"));
    expect(result.current).toBe(false);
    expect(media.queries).toContain("(min-width: 64rem)");

    act(() => media.set(true));
    expect(result.current).toBe(true);
  });
});
