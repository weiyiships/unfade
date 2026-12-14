import type { RestorationOptions } from "@/lib/validation/restoration-options";
import { upscaleLabel } from "./image-dimensions";

export type { RestorationOptions };

export type RestorationStep =
  | { kind: "restore" }
  | { kind: "faces" }
  | { kind: "colorize" }
  | { kind: "upscale"; factor: 2 | 4 };

/** Short names shown next to each option (picker, history). */
export const OPTION_LABELS: Record<StepKind, string> = {
  restore: "General restoration",
  faces: "Face enhancement",
  colorize: "Colorization",
  upscale: "Upscaling",
};

export const OPTION_DESCRIPTIONS: Record<StepKind, string> = {
  restore: "Repairs scratches, tears, dust, and fading.",
  faces: "Sharpens blurry faces so people look clearer.",
  colorize: "Adds natural color to black-and-white photos.",
  upscale: "Makes the photo larger and sharper for printing.",
};

export type StepKind = RestorationStep["kind"];

/** Fixed pipeline order (CLAUDE.md decision 6). Add new options here. */
export const PIPELINE_ORDER: readonly StepKind[] = [
  "restore",
  "faces",
  "colorize",
  "upscale",
];

function toStep(
  kind: StepKind,
  options: Partial<RestorationOptions>,
): RestorationStep | null {
  if (kind === "upscale") {
    return options.upscale ? { kind, factor: options.upscale } : null;
  }
  // General restoration is on unless explicitly turned off (FR-2), matching
  // the restorationOptionsSchema default.
  if (kind === "restore") return options.restore === false ? null : { kind };
  return options[kind] ? { kind } : null;
}

export function orderOptions(
  options: Partial<RestorationOptions>,
): RestorationStep[] {
  return PIPELINE_ORDER.map((kind) => toStep(kind, options)).filter(
    (step): step is RestorationStep => step !== null,
  );
}

/** The labels of the options a restoration used, in the order they ran (#16). */
export function describeOptions(options: RestorationOptions): string[] {
  return orderOptions(options).map((step) =>
    step.kind === "upscale"
      ? upscaleLabel(step.factor)
      : OPTION_LABELS[step.kind],
  );
}

/** One-word step names for the pipeline summary (#72). */
export const STEP_SHORT_LABELS: Record<Exclude<StepKind, "upscale">, string> = {
  restore: "Restore",
  faces: "Faces",
  colorize: "Colorize",
};

/**
 * The steps that will run, in the fixed order, e.g.
 * "Restore → Faces → Upscale 2×" (#72). Null when no step is on.
 */
export function pipelineSummary(
  options: Partial<RestorationOptions>,
): string | null {
  const steps = orderOptions(options).map((step) =>
    step.kind === "upscale"
      ? upscaleLabel(step.factor)
      : STEP_SHORT_LABELS[step.kind],
  );
  return steps.length > 0 ? steps.join(" → ") : null;
}
