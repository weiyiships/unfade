// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useNaturalSize } from "./use-natural-size";

/** jsdom never loads images: a stand-in whose load the test fires. */
class FakeImage {
  static created: FakeImage[] = [];
  onload: (() => void) | null = null;
  naturalWidth = 0;
  naturalHeight = 0;
  src = "";
  constructor() {
    FakeImage.created.push(this);
  }
  load(width: number, height: number) {
    this.naturalWidth = width;
    this.naturalHeight = height;
    this.onload?.();
  }
}

beforeEach(() => {
  FakeImage.created = [];
  vi.stubGlobal("Image", FakeImage);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("useNaturalSize (#71)", () => {
  it("is null without a src and loads nothing", () => {
    const { result } = renderHook(() => useNaturalSize(null));

    expect(result.current).toBeNull();
    expect(FakeImage.created).toHaveLength(0);
  });

  it("reports the decoded size once the image loads", () => {
    const { result } = renderHook(() => useNaturalSize("/a.png"));
    expect(result.current).toBeNull();

    act(() => FakeImage.created[0].load(128, 96));

    expect(FakeImage.created[0].src).toBe("/a.png");
    expect(result.current).toEqual({ width: 128, height: 96 });
  });

  it("forgets the old size when the src changes, and ignores a late load of the old one", () => {
    const { result, rerender } = renderHook(
      ({ src }: { src: string }) => useNaturalSize(src),
      { initialProps: { src: "/a.png" } },
    );
    act(() => FakeImage.created[0].load(128, 96));

    rerender({ src: "/b.png" });
    expect(result.current).toBeNull();
    act(() => FakeImage.created[0].load(1, 1));
    expect(result.current).toBeNull();

    act(() => FakeImage.created[1].load(256, 192));
    expect(result.current).toEqual({ width: 256, height: 192 });
  });

  it("ignores an image that decodes to no pixels", () => {
    const { result } = renderHook(() => useNaturalSize("/a.png"));

    act(() => FakeImage.created[0].load(0, 0));

    expect(result.current).toBeNull();
  });
});
