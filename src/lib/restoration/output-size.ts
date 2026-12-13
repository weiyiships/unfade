import "server-only";
import type { OutputSizeRules } from "@/lib/domain/image-dimensions";
import type { ProviderName } from "./provider-names";
import { configuredProviderName } from "./select-provider";

/**
 * `MAX_SIDE` in local-restorer/pipeline.py: the restorer shrinks every input
 * to this long side before the first step (a test keeps the two in sync).
 */
export const SELFHOSTED_MAX_INPUT_SIDE = 1280;

const UNKNOWN: OutputSizeRules = { maxInputSide: null, exact: false };

/**
 * How each provider's output size follows from the input (#70). Only these
 * two facts reach the page, never other provider details.
 *
 * - selfhosted: shrink to 1280 px, then SCUNet, GFPGAN (upscale=1, pasted
 *   back), and DDColor keep the size and Real-ESRGAN multiplies it by the
 *   factor, all by reading the code; not yet measured on a live restorer.
 * - fake: output is exactly input × factor (fake-provider.ts).
 * - replicate: Real-ESRGAN gets `scale: factor`, but whether the restore step
 *   (Bringing Old Photos Back to Life, HR: false) or any model resizes or
 *   caps its input is unverified, so the size is only approximate.
 * - gemini: not implemented.
 */
const RULES: Record<ProviderName, OutputSizeRules> = {
  fake: { maxInputSide: null, exact: true },
  replicate: UNKNOWN,
  gemini: UNKNOWN,
  selfhosted: { maxInputSide: SELFHOSTED_MAX_INPUT_SIDE, exact: true },
};

export function outputSizeRules(name: ProviderName): OutputSizeRules {
  return RULES[name];
}

/**
 * The rules for the provider new jobs start with. A misconfigured provider
 * gives unknown rules rather than breaking the page; starting a job reports
 * the configuration error.
 */
export function configuredOutputSizeRules(
  env: Record<string, string | undefined>,
): OutputSizeRules {
  try {
    return outputSizeRules(configuredProviderName(env));
  } catch {
    return UNKNOWN;
  }
}
