"use client";

import { CircleAlertIcon, DownloadIcon } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { DecorativeSpinner } from "@/components/ui/spinner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Field,
  FieldDescription,
  FieldLabel,
  FieldTitle,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Slider } from "@/components/ui/slider";
import {
  DOWNLOAD_EXTENSIONS,
  defaultExportBase,
  exportFileName,
} from "@/lib/domain/download-file-name";
import {
  formatDimensions,
  formatMegapixels,
  type ImageSize,
} from "@/lib/domain/image-dimensions";
import { useDownload } from "./use-download";
import {
  DOWNLOAD_FORMATS,
  type DownloadFormat,
  JPEG_QUALITY,
  MAX_EXPORT_NAME_LENGTH,
} from "@/lib/validation/download";

const FORMAT_LABELS: Record<DownloadFormat, string> = {
  png: "PNG",
  jpeg: "JPEG",
};

export type ExportDialogProps = {
  /** The succeeded restoration to export; null disables Export. */
  restorationId: string | null;
  /** Pixel size of the full stored result (not the canvas), null until measured. */
  size: ImageSize | null;
  /**
   * The original photo's file name. The name field starts as its default
   * export name ("grandma-restored"). Without it the field starts empty and
   * the server picks that same default from the stored original name.
   */
  defaultName?: string;
};

/**
 * The owner-checked download URL. `name` is sent only when typed, and
 * `quality` only for JPEG when it differs from the server's default, so the
 * default export of a stored JPEG stays byte for byte.
 */
function downloadHref(
  restorationId: string,
  format: DownloadFormat,
  name: string,
  quality: number,
): string {
  const params = new URLSearchParams({ format });
  if (name.trim()) params.set("name", name);
  if (format === "jpeg" && quality !== JPEG_QUALITY.default) {
    params.set("quality", String(quality));
  }
  return `/api/restorations/${encodeURIComponent(restorationId)}/download?${params}`;
}

/**
 * Export action and dialog for a restored photo (#74): file name, PNG or
 * JPEG, JPEG quality, and the real export size. Download fetches the
 * owner-checked route (which names the file and sends it at full resolution),
 * holds the response in the browser as a Blob, and saves it through an object
 * URL (`useDownload`), so a failure shows in the dialog instead of nowhere
 * (#126).
 */
export function ExportDialog({
  restorationId,
  size,
  defaultName,
}: ExportDialogProps) {
  const id = useId();
  const { busy, error, download, clearError } = useDownload();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [format, setFormat] = useState<DownloadFormat>("png");
  const [quality, setQuality] = useState<number>(JPEG_QUALITY.default);

  const nameId = `${id}-name`;
  const nameHintId = `${id}-name-hint`;
  const formatLabelId = `${id}-format`;
  const qualityLabelId = `${id}-quality`;
  const extension = DOWNLOAD_EXTENSIONS[format];
  const savesAs =
    defaultName === undefined && !name.trim()
      ? `Saves with the original photo's name, as .${extension}`
      : `Saves as ${exportFileName(name, defaultName ?? "", format)}`;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // Each opening starts from the current photo's default name.
        if (next) {
          clearError();
          setName(
            defaultName === undefined ? "" : defaultExportBase(defaultName),
          );
        }
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button disabled={!restorationId}>
          <DownloadIcon aria-hidden="true" />
          Export
        </Button>
      </DialogTrigger>
      {restorationId ? (
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Export photo</DialogTitle>
            <DialogDescription>
              Saves the restored photo to your device at full resolution.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-5">
            <Field>
              <FieldLabel htmlFor={nameId}>File name</FieldLabel>
              <div className="flex items-center gap-2">
                <Input
                  id={nameId}
                  value={name}
                  maxLength={MAX_EXPORT_NAME_LENGTH}
                  autoComplete="off"
                  spellCheck={false}
                  aria-describedby={nameHintId}
                  onChange={(event) => setName(event.target.value)}
                />
                <span aria-hidden="true" className="text-muted-foreground">
                  .{extension}
                </span>
              </div>
              <FieldDescription id={nameHintId} aria-live="polite">
                {savesAs}
              </FieldDescription>
            </Field>

            <Field>
              <FieldTitle id={formatLabelId}>Format</FieldTitle>
              <RadioGroup
                value={format}
                aria-labelledby={formatLabelId}
                onValueChange={(next) => {
                  const choice = DOWNLOAD_FORMATS.find((f) => f === next);
                  if (choice) setFormat(choice);
                }}
                className="grid-cols-2"
              >
                {DOWNLOAD_FORMATS.map((choice) => {
                  const itemId = `${id}-format-${choice}`;
                  return (
                    <FieldLabel key={choice} htmlFor={itemId}>
                      <Field orientation="horizontal" className="min-h-11">
                        <RadioGroupItem
                          value={choice}
                          id={itemId}
                          aria-labelledby={`${itemId}-label`}
                        />
                        <FieldTitle id={`${itemId}-label`}>
                          {FORMAT_LABELS[choice]}
                        </FieldTitle>
                      </Field>
                    </FieldLabel>
                  );
                })}
              </RadioGroup>
            </Field>

            {format === "jpeg" ? (
              <Field>
                <div className="flex items-center justify-between">
                  <FieldTitle id={qualityLabelId}>JPEG quality</FieldTitle>
                  <span className="text-muted-foreground tabular-nums">
                    {quality}
                  </span>
                </div>
                <Slider
                  className="min-h-11"
                  value={[quality]}
                  min={JPEG_QUALITY.min}
                  max={JPEG_QUALITY.max}
                  step={1}
                  thumbLabel="JPEG quality"
                  onValueChange={([next]) => {
                    if (next !== undefined) setQuality(next);
                  }}
                />
                <FieldDescription>
                  Lower quality makes a smaller file.
                </FieldDescription>
              </Field>
            ) : null}

            <div className="grid gap-1">
              <FieldTitle>Export size</FieldTitle>
              <p className="text-muted-foreground">
                {size
                  ? `${formatDimensions(size)} · ${formatMegapixels(size)}`
                  : "Not measured yet. The file keeps the full restored resolution."}
              </p>
            </div>
          </div>

          {error && (
            <p
              role="alert"
              className="text-destructive flex items-start gap-2 text-sm"
            >
              <CircleAlertIcon
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0"
              />
              {error}
            </p>
          )}

          <DialogFooter>
            <Button
              aria-busy={busy || undefined}
              aria-disabled={busy || undefined}
              className="aria-disabled:opacity-50"
              onClick={() =>
                void download(
                  downloadHref(restorationId, format, name, quality),
                  exportFileName(name, defaultName ?? "", format),
                ).then((ok) => {
                  if (ok) setOpen(false);
                })
              }
            >
              {busy ? (
                <DecorativeSpinner />
              ) : (
                <DownloadIcon aria-hidden="true" />
              )}
              {busy ? "Preparing…" : `Download ${FORMAT_LABELS[format]}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
