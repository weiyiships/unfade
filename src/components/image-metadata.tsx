import {
  expectedOutputSize,
  formatDimensions,
  formatMegapixels,
  formatSizeChange,
  type ImageSize,
  isInputCapped,
  type OutputSizeRules,
} from "@/lib/domain/image-dimensions";
import type { RestorationOptions } from "@/lib/validation/restoration-options";

function sizeText(size: ImageSize): string {
  return `${formatDimensions(size)} · ${formatMegapixels(size)}`;
}

/**
 * Truthful image dimensions (#70): the original's W × H and megapixels, the
 * expected output before processing, and the measured output after.
 *
 * - `original`: the photo's stored width and height.
 * - `options`: the options chosen (or used); null hides the estimate.
 * - `sizeRules`: from the server for the selected provider
 *   (`configuredOutputSizeRules`): its input cap, and whether the estimate is
 *   exact ("Expected") or not verified ("Expected about").
 * - `output`: the result's natural size once it has loaded. When set, it
 *   replaces the estimate.
 */
export function ImageMetadata({
  original,
  options,
  sizeRules,
  output = null,
}: {
  original: ImageSize;
  options: Partial<RestorationOptions> | null;
  sizeRules: OutputSizeRules;
  output?: ImageSize | null;
}) {
  const { maxInputSide, exact } = sizeRules;
  const expected =
    options && !output
      ? expectedOutputSize(original, options, { maxInputSide })
      : null;
  const change = output ? formatSizeChange(original, output) : null;
  const capped = isInputCapped(original, maxInputSide);

  return (
    <div className="flex flex-col gap-2 text-sm">
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <dt className="text-muted-foreground">Original</dt>
        <dd className="tabular-nums">{sizeText(original)}</dd>
        {expected && (
          <>
            <dt className="text-muted-foreground">
              {exact ? "Expected" : "Expected about"}
            </dt>
            <dd className="tabular-nums">{sizeText(expected)}</dd>
          </>
        )}
        {output && (
          <>
            <dt className="text-muted-foreground">Output</dt>
            <dd className="tabular-nums">
              {sizeText(output)}
              {change && ` (${change})`}
            </dd>
          </>
        )}
      </dl>
      {capped && (
        <p className="text-muted-foreground text-xs">
          Photos larger than {maxInputSide} px on the long side are reduced to{" "}
          {maxInputSide} px before restoring.
        </p>
      )}
    </div>
  );
}
