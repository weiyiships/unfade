"use client";

import {
  Columns2Icon,
  ImageIcon,
  type LucideIcon,
  SparklesIcon,
  SquareSplitHorizontalIcon,
} from "lucide-react";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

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
        <ToggleGroupItem
          key={value}
          value={value}
          aria-label={label}
          className="min-w-11"
        >
          <Icon aria-hidden="true" />
          <span className="hidden sm:inline">{short}</span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
