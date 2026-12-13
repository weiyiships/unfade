"use client";

import { useId } from "react";
import { Checkbox } from "@/components/ui/checkbox";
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
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  OPTION_DESCRIPTIONS,
  OPTION_LABELS,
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
  { value: "2", label: "2x" },
  { value: "4", label: "4x" },
];

// Taken from the schema so the picker can't drift from it: general
// restoration is on unless turned off (FR-2).
const FLAG_DEFAULTS: Record<Flag, boolean> = restorationOptionsSchema.parse({});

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

/**
 * The restoration options (FR-3) as shadcn/ui choice cards: a checkbox per
 * step and a radio group for the upscale factor. It shows only the `error` it
 * is given, so the owner decides when a message is due (after an attempt to
 * apply, #69).
 */
export function RestorationOptionsPicker({
  value,
  onChange,
  disabled = false,
  error = null,
}: {
  value: RestorationOptionsInput;
  onChange: (
    next: RestorationOptionsInput,
    parsed: RestorationOptions | null,
  ) => void;
  disabled?: boolean;
  error?: string | null;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const upscaleLabelId = `${id}-upscale-label`;
  const upscaleDescriptionId = `${id}-upscale-description`;

  const upscale: UpscaleChoice =
    value.upscale === 2 ? "2" : value.upscale === 4 ? "4" : "off";

  function emit(next: RestorationOptionsInput) {
    const parsed = restorationOptionsSchema.safeParse(next);
    onChange(next, parsed.success ? parsed.data : null);
  }

  return (
    <FieldSet
      disabled={disabled}
      aria-invalid={error ? true : undefined}
      aria-describedby={error ? errorId : undefined}
    >
      <FieldLegend variant="label">Restoration options</FieldLegend>

      <FieldGroup className="gap-2">
        {FLAGS.map((flag) => {
          const inputId = `${id}-${flag}`;
          const labelId = `${inputId}-label`;
          const descriptionId = `${inputId}-description`;
          return (
            <FieldLabel key={flag} htmlFor={inputId}>
              <Field orientation="horizontal" data-disabled={disabled}>
                <Checkbox
                  id={inputId}
                  checked={value[flag] ?? FLAG_DEFAULTS[flag]}
                  disabled={disabled}
                  aria-labelledby={labelId}
                  aria-describedby={descriptionId}
                  onCheckedChange={(checked) =>
                    emit({ ...value, [flag]: checked === true })
                  }
                />
                <FieldContent>
                  <FieldTitle id={labelId}>{OPTION_LABELS[flag]}</FieldTitle>
                  <FieldDescription id={descriptionId}>
                    {OPTION_DESCRIPTIONS[flag]}
                  </FieldDescription>
                </FieldContent>
              </Field>
            </FieldLabel>
          );
        })}
      </FieldGroup>

      <Field data-disabled={disabled} className="gap-2">
        <FieldContent>
          <FieldTitle id={upscaleLabelId}>{OPTION_LABELS.upscale}</FieldTitle>
          <FieldDescription id={upscaleDescriptionId}>
            {OPTION_DESCRIPTIONS.upscale}
          </FieldDescription>
        </FieldContent>
        <RadioGroup
          value={upscale}
          disabled={disabled}
          aria-labelledby={upscaleLabelId}
          aria-describedby={upscaleDescriptionId}
          onValueChange={(next) => {
            const choice = UPSCALE_CHOICES.find((c) => c.value === next);
            if (choice) emit(withUpscale(value, choice.value));
          }}
          className="grid-cols-3"
        >
          {UPSCALE_CHOICES.map((choice) => {
            const itemId = `${id}-upscale-${choice.value}`;
            return (
              <FieldLabel key={choice.value} htmlFor={itemId}>
                <Field orientation="horizontal" className="min-h-11">
                  <RadioGroupItem
                    value={choice.value}
                    id={itemId}
                    aria-labelledby={`${itemId}-label`}
                  />
                  <FieldTitle id={`${itemId}-label`}>{choice.label}</FieldTitle>
                </Field>
              </FieldLabel>
            );
          })}
        </RadioGroup>
      </Field>

      {error ? <FieldError id={errorId}>{error}</FieldError> : null}
    </FieldSet>
  );
}
