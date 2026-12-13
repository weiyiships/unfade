"use client";

import { useId } from "react";
import {
  EraserIcon,
  InfoIcon,
  type LucideIcon,
  PaletteIcon,
  RotateCcwIcon,
  ScalingIcon,
  ScanFaceIcon,
  SlidersHorizontalIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FieldTitle,
} from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  expectedOutputSize,
  formatDimensions,
  type ImageSize,
  type OutputSizeRules,
} from "@/lib/domain/image-dimensions";
import {
  OPTION_DESCRIPTIONS,
  pipelineSummary,
  type StepKind,
} from "@/lib/domain/restoration-options";
import {
  type RestorationOptions,
  type RestorationOptionsInput,
  restorationOptionsSchema,
} from "@/lib/validation/restoration-options";

type Flag = "restore" | "faces" | "colorize";
type UpscaleChoice = "off" | "2" | "4";

const FLAGS: readonly Flag[] = ["restore", "faces", "colorize"];
const UPSCALE_CHOICES: readonly { value: UpscaleChoice; label: string }[] = [
  { value: "off", label: "Off" },
  { value: "2", label: "2×" },
  { value: "4", label: "4×" },
];

/** Section titles of the Adjustments panel (#72), in pipeline order. */
const SECTION_TITLES: Record<StepKind, string> = {
  restore: "Restoration",
  faces: "Face enhancement",
  colorize: "Colorization",
  upscale: "Super resolution",
};

const SECTION_ICONS: Record<StepKind, LucideIcon> = {
  restore: EraserIcon,
  faces: ScanFaceIcon,
  colorize: PaletteIcon,
  upscale: ScalingIcon,
};

/** Secondary detail, in a tooltip: where each step runs in the fixed order. */
const SECTION_HINTS: Record<StepKind, string> = {
  restore: "Runs first, before every other step that is on.",
  faces:
    "Runs after Restoration and before Colorization and Super resolution, when they are on.",
  colorize:
    "Runs after Restoration and Face enhancement, and before Super resolution, when they are on.",
  upscale: "Runs last, after every other step that is on.",
};

const RESET_HINT = "Back to the defaults: restoration only.";

// Taken from the schema so the picker can't drift from it: general
// restoration is on unless turned off (FR-2).
const DEFAULTS: RestorationOptions = restorationOptionsSchema.parse({});

// Without rules from the server, the input cap is unknown, so the size is
// only an estimate.
const UNKNOWN_SIZE_RULES: OutputSizeRules = {
  maxInputSide: null,
  exact: false,
};

function withUpscale(
  value: RestorationOptionsInput,
  choice: UpscaleChoice,
): RestorationOptionsInput {
  if (choice !== "off") return { ...value, upscale: choice === "2" ? 2 : 4 };
  // "Off" omits the key: the schema rejects null and 0.
  const next = { ...value };
  delete next.upscale;
  return next;
}

function isDefault(value: RestorationOptionsInput): boolean {
  const parsed = restorationOptionsSchema.safeParse(value);
  if (!parsed.success) return false;
  const o = parsed.data;
  return (
    o.restore === DEFAULTS.restore &&
    o.faces === DEFAULTS.faces &&
    o.colorize === DEFAULTS.colorize &&
    o.upscale === DEFAULTS.upscale
  );
}

function SectionHint({ kind }: { kind: StepKind }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`More about ${SECTION_TITLES[kind]}`}
          className="text-muted-foreground shrink-0"
        >
          <InfoIcon aria-hidden="true" />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top">{SECTION_HINTS[kind]}</TooltipContent>
    </Tooltip>
  );
}

function SectionIcon({ kind }: { kind: StepKind }) {
  const Icon = SECTION_ICONS[kind];
  return (
    <Icon
      aria-hidden="true"
      className="text-muted-foreground mt-0.5 size-4 shrink-0"
    />
  );
}

/**
 * The Adjustments controls (#72): the restoration options (FR-3) as one
 * section per step, each with a switch, and a segmented Off / 2× / 4×
 * control for super resolution. Shows the active pipeline in its fixed order
 * and resets the pending settings to the defaults; it never touches results.
 *
 * It shows only the `error` it is given, so the owner decides when a message
 * is due (after an attempt to apply, #69). With `original`, it shows the
 * expected output size for the chosen factor (`sizeRules` from the server;
 * without them the size is marked "about").
 *
 * No strength sliders: the pinned models aren't exposed with a tested
 * strength parameter through our adapters.
 */
export function RestorationOptionsPicker({
  value,
  onChange,
  disabled = false,
  error = null,
  original = null,
  sizeRules = UNKNOWN_SIZE_RULES,
}: {
  value: RestorationOptionsInput;
  onChange: (
    next: RestorationOptionsInput,
    parsed: RestorationOptions | null,
  ) => void;
  disabled?: boolean;
  error?: string | null;
  original?: ImageSize | null;
  sizeRules?: OutputSizeRules;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const upscaleLabelId = `${id}-upscale-label`;
  const upscaleDescriptionId = `${id}-upscale-description`;
  const resetHintId = `${id}-reset-hint`;

  const upscale: UpscaleChoice =
    value.upscale === 2 ? "2" : value.upscale === 4 ? "4" : "off";
  const summary = pipelineSummary(value);
  const expected = original
    ? expectedOutputSize(original, value, {
        maxInputSide: sizeRules.maxInputSide,
      })
    : null;

  function emit(next: RestorationOptionsInput) {
    const parsed = restorationOptionsSchema.safeParse(next);
    onChange(next, parsed.success ? parsed.data : null);
  }

  return (
    <TooltipProvider>
      <FieldSet
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        className="gap-3"
      >
        <FieldLegend className="flex items-center gap-2">
          <SlidersHorizontalIcon aria-hidden="true" className="size-4" />
          Adjustments
        </FieldLegend>

        <p className="text-muted-foreground text-sm">
          <span className="sr-only">Pipeline: </span>
          <span data-testid="pipeline-summary" className="text-foreground">
            {summary ?? "No steps selected"}
          </span>
        </p>

        <FieldGroup className="gap-1">
          {FLAGS.map((flag) => {
            const inputId = `${id}-${flag}`;
            const descriptionId = `${inputId}-description`;
            return (
              <Field
                key={flag}
                orientation="horizontal"
                data-disabled={disabled}
                className="min-h-11 items-center"
              >
                <SectionIcon kind={flag} />
                <FieldContent>
                  <FieldLabel htmlFor={inputId}>
                    {SECTION_TITLES[flag]}
                  </FieldLabel>
                  <FieldDescription id={descriptionId}>
                    {OPTION_DESCRIPTIONS[flag]}
                  </FieldDescription>
                </FieldContent>
                <SectionHint kind={flag} />
                <Switch
                  id={inputId}
                  checked={value[flag] ?? DEFAULTS[flag]}
                  disabled={disabled}
                  aria-describedby={descriptionId}
                  onCheckedChange={(checked) =>
                    emit({ ...value, [flag]: checked })
                  }
                />
              </Field>
            );
          })}

          <Field data-disabled={disabled} className="gap-2">
            <div className="flex items-center gap-2">
              <SectionIcon kind="upscale" />
              <FieldContent>
                <FieldTitle id={upscaleLabelId}>
                  {SECTION_TITLES.upscale}
                </FieldTitle>
                <FieldDescription id={upscaleDescriptionId}>
                  {OPTION_DESCRIPTIONS.upscale}
                </FieldDescription>
              </FieldContent>
              <SectionHint kind="upscale" />
            </div>
            <ToggleGroup
              type="single"
              variant="outline"
              spacing={0}
              value={upscale}
              disabled={disabled}
              aria-labelledby={upscaleLabelId}
              aria-describedby={upscaleDescriptionId}
              onValueChange={(next) => {
                // A click on the chosen factor would clear it: keep it.
                const choice = UPSCALE_CHOICES.find((c) => c.value === next);
                if (choice) emit(withUpscale(value, choice.value));
              }}
              className="w-full"
            >
              {UPSCALE_CHOICES.map((choice) => (
                <ToggleGroupItem
                  key={choice.value}
                  value={choice.value}
                  className="data-[state=on]:bg-primary data-[state=on]:text-primary-foreground flex-1 tabular-nums"
                >
                  {choice.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            {expected && (
              <p
                data-testid="expected-output"
                className="text-muted-foreground text-sm tabular-nums"
              >
                Expected output{sizeRules.exact ? "" : " about"}{" "}
                <span className="text-foreground">
                  {formatDimensions(expected)}
                </span>
              </p>
            )}
          </Field>
        </FieldGroup>

        <div className="flex flex-wrap items-center gap-x-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled || isDefault(value)}
            aria-describedby={resetHintId}
            onClick={() => emit({})}
            className="-ml-2.5"
          >
            <RotateCcwIcon aria-hidden="true" data-icon="inline-start" />
            Reset adjustments
          </Button>
          <span id={resetHintId} className="text-muted-foreground text-xs">
            {RESET_HINT}
          </span>
        </div>

        {error ? <FieldError id={errorId}>{error}</FieldError> : null}
      </FieldSet>
    </TooltipProvider>
  );
}
