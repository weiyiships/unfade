"use client";

import { useId } from "react";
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

export function RestorationOptionsPicker({
  value,
  onChange,
  disabled = false,
}: {
  value: RestorationOptionsInput;
  onChange: (
    next: RestorationOptionsInput,
    parsed: RestorationOptions | null,
  ) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const upscaleLabelId = `${id}-upscale-label`;
  const upscaleDescriptionId = `${id}-upscale-description`;

  const result = restorationOptionsSchema.safeParse(value);
  const error = result.success ? null : result.error.issues[0]?.message;
  const upscale: UpscaleChoice =
    value.upscale === 2 ? "2" : value.upscale === 4 ? "4" : "off";

  function emit(next: RestorationOptionsInput) {
    const parsed = restorationOptionsSchema.safeParse(next);
    onChange(next, parsed.success ? parsed.data : null);
  }

  return (
    <fieldset
      disabled={disabled}
      aria-invalid={error ? true : undefined}
      aria-describedby={error ? errorId : undefined}
      className="flex w-full flex-col gap-2"
    >
      <legend className="mb-2 text-base font-semibold">
        Restoration options
      </legend>

      {FLAGS.map((flag) => {
        const inputId = `${id}-${flag}`;
        const labelId = `${inputId}-label`;
        const descriptionId = `${inputId}-description`;
        return (
          <label
            key={flag}
            htmlFor={inputId}
            className="border-foreground/15 has-[:checked]:border-foreground/60 has-[:focus-visible]:outline-foreground flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border p-3 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2"
          >
            <input
              id={inputId}
              type="checkbox"
              checked={value[flag] ?? FLAG_DEFAULTS[flag]}
              aria-labelledby={labelId}
              aria-describedby={descriptionId}
              onChange={(event) =>
                emit({ ...value, [flag]: event.currentTarget.checked })
              }
              className="accent-foreground mt-0.5 size-5 shrink-0 focus-visible:outline-none"
            />
            <span className="flex flex-col gap-0.5">
              <span id={labelId} className="text-sm font-medium">
                {OPTION_LABELS[flag]}
              </span>
              <span id={descriptionId} className="text-foreground/70 text-sm">
                {OPTION_DESCRIPTIONS[flag]}
              </span>
            </span>
          </label>
        );
      })}

      <div
        role="radiogroup"
        aria-labelledby={upscaleLabelId}
        aria-describedby={upscaleDescriptionId}
        className="border-foreground/15 flex flex-col gap-2 rounded-lg border p-3"
      >
        <span className="flex flex-col gap-0.5">
          <span id={upscaleLabelId} className="text-sm font-medium">
            {OPTION_LABELS.upscale}
          </span>
          <span
            id={upscaleDescriptionId}
            className="text-foreground/70 text-sm"
          >
            {OPTION_DESCRIPTIONS.upscale}
          </span>
        </span>
        <div className="grid grid-cols-3 gap-2">
          {UPSCALE_CHOICES.map((choice) => (
            <label
              key={choice.value}
              className="border-foreground/15 has-[:checked]:bg-foreground has-[:checked]:text-background has-[:focus-visible]:outline-foreground flex min-h-11 cursor-pointer items-center justify-center rounded-md border text-sm font-medium has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2"
            >
              <input
                type="radio"
                name={`${id}-upscale`}
                value={choice.value}
                checked={upscale === choice.value}
                onChange={() => emit(withUpscale(value, choice.value))}
                className="sr-only"
              />
              {choice.label}
            </label>
          ))}
        </div>
      </div>

      {error ? (
        <p id={errorId} role="alert" className="text-danger text-sm">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
