"use client";

import { useState } from "react";

/**
 * Before and after comparison of an original and a restored photo (#13,
 * FR-4). The restored photo sits on top of the original, clipped at the
 * divider: the original shows to its left, the restored photo to its right.
 *
 * The divider is a native range input, so mouse, touch, and keyboard
 * (arrows, Home, End, Page Up/Down) all work with no extra code. It sits
 * under the photo rather than over it, so dragging on the photo still
 * scrolls the page.
 */
export function CompareImages({
  originalSrc,
  restoredSrc,
}: {
  originalSrc: string;
  restoredSrc: string;
}) {
  const [position, setPosition] = useState(50);

  return (
    <div className="flex w-full flex-col gap-3">
      <div
        role="region"
        aria-label="Before and after"
        className="relative w-full overflow-hidden rounded-lg"
      >
        {/* Plain img: next/image would fetch it without the owner's cookie. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={originalSrc}
          alt="Original photo"
          draggable={false}
          className="block h-auto w-full select-none"
        />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={restoredSrc}
          alt="Restored photo"
          draggable={false}
          className="absolute inset-0 h-full w-full select-none"
          style={{ clipPath: `inset(0 0 0 ${position}%)` }}
        />
        <div
          data-testid="compare-divider"
          aria-hidden="true"
          className="bg-background pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 shadow-[0_0_0_1px_var(--foreground)]"
          style={{ left: `${position}%` }}
        />
      </div>

      <input
        type="range"
        min={0}
        max={100}
        step={1}
        value={position}
        aria-label="Compare before and after"
        aria-valuetext={`${position}% original, ${100 - position}% restored`}
        onChange={(event) => setPosition(Number(event.target.value))}
        className="accent-foreground min-h-11 w-full touch-pan-y"
      />
    </div>
  );
}
