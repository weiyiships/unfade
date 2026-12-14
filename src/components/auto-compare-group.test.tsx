// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installMatchMedia } from "@/test/match-media";
import { RELEASE_EVENT } from "./auto-compare";
import {
  AutoCompareGroup,
  GAP_MS,
  RETRY_MS,
  START_DELAY_MS,
} from "./auto-compare-group";

let motion: ReturnType<typeof installMatchMedia>;
beforeEach(() => {
  vi.useFakeTimers();
  // Matches means "prefers reduced motion".
  motion = installMatchMedia(false);
});
afterEach(() => {
  vi.useRealTimers();
});

/** Bare tiles: the group only reads their data attributes. */
function setup(count = 3) {
  render(
    <AutoCompareGroup className="grid">
      {Array.from({ length: count }, (_, i) => (
        <li key={i}>
          <div data-slot="auto-compare" data-mode="auto" data-testid="tile">
            <div className="auto-compare-after" data-testid={`after-${i}`} />
          </div>
        </li>
      ))}
    </AutoCompareGroup>,
  );
  return screen.getAllByTestId("tile");
}

const playing = (tiles: HTMLElement[]) =>
  tiles.flatMap((tile, i) => ("playing" in tile.dataset ? [i] : []));

/** The reveal on tile `i` finishes. */
function finish(i: number, animationName = "auto-compare-reveal") {
  // jsdom has no AnimationEvent, so fireEvent would drop animationName.
  const event = Object.assign(new Event("animationend", { bubbles: true }), {
    animationName,
  });
  act(() => {
    screen.getByTestId(`after-${i}`).dispatchEvent(event);
  });
}

describe("AutoCompareGroup", () => {
  it("plays one tile at a time, in order, and loops", () => {
    const tiles = setup();
    expect(playing(tiles)).toEqual([]);
    act(() => vi.advanceTimersByTime(START_DELAY_MS));
    expect(playing(tiles)).toEqual([0]);

    // The line's own animation ending is not the reveal ending.
    finish(0, "auto-compare-line");
    expect(playing(tiles)).toEqual([0]);

    finish(0);
    expect(playing(tiles)).toEqual([]);
    act(() => vi.advanceTimersByTime(GAP_MS));
    expect(playing(tiles)).toEqual([1]);
    finish(1);
    act(() => vi.advanceTimersByTime(GAP_MS));
    expect(playing(tiles)).toEqual([2]);
    finish(2);
    act(() => vi.advanceTimersByTime(GAP_MS));
    expect(playing(tiles)).toEqual([0]);
  });

  it("skips tiles that are off screen, hovered, or held by the user", () => {
    const tiles = setup();
    tiles[0]?.setAttribute("data-mode", "manual");
    tiles[1]?.setAttribute("data-offscreen", "");
    tiles[2]?.setAttribute("data-paused", "");
    act(() => vi.advanceTimersByTime(START_DELAY_MS));
    expect(playing(tiles)).toEqual([]);
    tiles[2]?.removeAttribute("data-paused");
    act(() => vi.advanceTimersByTime(RETRY_MS));
    expect(playing(tiles)).toEqual([2]);
  });

  it("moves on when the playing tile gives up its turn", () => {
    const tiles = setup();
    act(() => vi.advanceTimersByTime(START_DELAY_MS));
    const first = tiles[0];
    if (!first) throw new Error("no tile");
    act(() => {
      delete first.dataset.playing;
      first.dispatchEvent(new Event(RELEASE_EVENT, { bubbles: true }));
    });
    act(() => vi.advanceTimersByTime(GAP_MS));
    expect(playing(tiles)).toEqual([1]);
  });

  it("waits while no tile can play, then starts again", () => {
    const tiles = setup(2);
    for (const tile of tiles) tile.setAttribute("data-offscreen", "");
    act(() => vi.advanceTimersByTime(START_DELAY_MS + RETRY_MS * 3));
    expect(playing(tiles)).toEqual([]);
    tiles[1]?.removeAttribute("data-offscreen");
    act(() => vi.advanceTimersByTime(RETRY_MS));
    expect(playing(tiles)).toEqual([1]);
  });

  it("plays nothing when motion is reduced", () => {
    motion.set(true);
    const tiles = setup();
    act(() => vi.advanceTimersByTime(START_DELAY_MS + RETRY_MS * 3));
    expect(playing(tiles)).toEqual([]);
  });
});
