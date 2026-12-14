"use client";

import {
  Columns2Icon,
  ImageIcon,
  type LucideIcon,
  SparklesIcon,
  SquareSplitHorizontalIcon,
} from "lucide-react";
import type { ComponentProps } from "react";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { IconTooltip } from "@/components/ui/tooltip";

export type CompareMode = "slider" | "side-by-side" | "original" | "restored";

export const COMPARE_MODES: ReadonlyArray<{
  value: CompareMode;
  /** The accessible name; it contains the visible text. */
  label: string;
  /** Shown from the sm breakpoint; below it the icon stands alone. */
  short: string;
  icon: LucideIcon;
}> = [
  {
    value: "slider",
    label: "Slider",
    short: "Slider",
    icon: SquareSplitHorizontalIcon,
  },
  {
    value: "side-by-side",
    label: "Side by side",
    short: "Side by side",
    icon: Columns2Icon,
  },
  {
    value: "original",
    label: "Original only",
    short: "Original",
    icon: ImageIcon,
  },
  {
    value: "restored",
    label: "Restored only",
    short: "Restored",
    icon: SparklesIcon,
  },
];

const isMode = (value: string): value is CompareMode =>
  COMPARE_MODES.some((m) => m.value === value);

/**
 * A toggle item that keeps its own `data-state` ("on" or "off", which its
 * styles use) when a tooltip trigger wraps it: the trigger would pass its
 * own ("closed", "delayed-open") over it.
 */
function ModeItem(
  props: ComponentProps<typeof ToggleGroupItem> & { "data-state"?: string },
) {
  const own = { ...props };
  delete own["data-state"];
  return <ToggleGroupItem {...own} />;
}

/** Slider, Side by side, Original only, Restored only: one is always on. */
export function CompareModeToggle({
  mode,
  onModeChange,
  className,
}: {
  mode: CompareMode;
  onModeChange: (mode: CompareMode) => void;
  className?: string;
}) {
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      spacing={0}
      aria-label="Comparison view"
      value={mode}
      // Radix sends "" when the active item is pressed again: keep it on.
      onValueChange={(value) => {
        if (isMode(value)) onModeChange(value);
      }}
      className={className}
    >
      {COMPARE_MODES.map(({ value, label, short, icon: Icon }) => (
        // Below sm the icon stands alone, so it gets a tooltip (#77).
        <IconTooltip key={value} label={label}>
          <ModeItem value={value} aria-label={label} className="min-w-11">
            <Icon aria-hidden="true" />
            <span className="hidden sm:inline">{short}</span>
          </ModeItem>
        </IconTooltip>
      ))}
    </ToggleGroup>
  );
}
