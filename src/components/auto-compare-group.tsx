"use client";

import { type ReactNode, useEffect, useRef } from "react";
import { prefersReducedMotion, RELEASE_EVENT } from "./auto-compare";

/** From hydration to the first reveal. */
export const START_DELAY_MS = 600;
/** The original rests this long between one tile's reveal and the next. */
export const GAP_MS = 800;
/** How often to look again while no tile can play. */
export const RETRY_MS = 1000;

const TILE = '[data-slot="auto-compare"]';

/**
 * A list of `AutoCompare` tiles that take turns: exactly one plays its
 * reveal at a time, in order, then the next, looping. A tile that is off
 * screen, hovered, held by the user, or in a hidden tab is skipped; one that gives up
 * its turn mid-reveal (RELEASE_EVENT) hands it on. No re-renders: turns are
 * the `data-playing` attribute, and a turn ends on the reveal's
 * `animationend` (or `animationcancel`, if reduced motion turns on mid-way).
 */
export function AutoCompareGroup({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    let current = -1;
    let active: HTMLElement | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const schedule = (ms: number) => {
      clearTimeout(timer);
      timer = setTimeout(playNext, ms);
    };
    const canPlay = (tile: HTMLElement) =>
      tile.dataset.mode === "auto" &&
      !("offscreen" in tile.dataset) &&
      // Under the pointer: it would start paused and hold up the rest.
      !("paused" in tile.dataset) &&
      !document.hidden;

    function playNext() {
      active = null;
      if (prefersReducedMotion()) return schedule(RETRY_MS);
      const tiles = [...(list?.querySelectorAll<HTMLElement>(TILE) ?? [])];
      for (let step = 1; step <= tiles.length; step++) {
        const index = (current + step) % tiles.length;
        const tile = tiles[index];
        if (tile && canPlay(tile)) {
          current = index;
          active = tile;
          tile.dataset.playing = "";
          return;
        }
      }
      schedule(RETRY_MS);
    }

    const finish = (target: EventTarget | null) => {
      if (!(target instanceof Element)) return;
      const tile = target.closest<HTMLElement>(TILE);
      if (!tile || tile !== active) return;
      delete tile.dataset.playing;
      active = null;
      schedule(GAP_MS);
    };
    const onAnimationDone = (event: Event) => {
      if ((event as AnimationEvent).animationName === "auto-compare-reveal") {
        finish(event.target);
      }
    };
    const onRelease = (event: Event) => finish(event.target);

    list.addEventListener("animationend", onAnimationDone);
    list.addEventListener("animationcancel", onAnimationDone);
    list.addEventListener(RELEASE_EVENT, onRelease);
    schedule(START_DELAY_MS);
    return () => {
      clearTimeout(timer);
      list.removeEventListener("animationend", onAnimationDone);
      list.removeEventListener("animationcancel", onAnimationDone);
      list.removeEventListener(RELEASE_EVENT, onRelease);
    };
  }, []);

  return (
    <ul ref={listRef} className={className}>
      {children}
    </ul>
  );
}
