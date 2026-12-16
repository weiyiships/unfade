"use client";

import { CircleAlertIcon, DownloadIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { DecorativeSpinner } from "@/components/ui/spinner";
import { DOWNLOAD_EXTENSIONS } from "@/lib/domain/download-file-name";
import {
  DOWNLOAD_FORMATS,
  type DownloadFormat,
} from "@/lib/validation/download";
import { useDownload } from "./use-download";

const LABELS = { png: "Download PNG", jpeg: "Download JPEG" } as const;

/**
 * PNG and JPEG download buttons for a restored photo (PRD FR-5, #14). Each
 * fetches the owner-checked route, which names the file and keeps the full
 * resolution, and saves the response; a failure shows here (#126).
 */
export function DownloadRestoredPhoto({
  restorationId,
}: {
  restorationId: string;
}) {
  const { busy, error, download } = useDownload();
  const [active, setActive] = useState<DownloadFormat | null>(null);

  return (
    <div className="grid gap-2">
      <div
        role="group"
        aria-label="Download restored photo"
        className="grid grid-cols-2 gap-2"
      >
        {DOWNLOAD_FORMATS.map((format) => {
          const working = busy && active === format;
          return (
            <Button
              key={format}
              variant={format === "png" ? "default" : "outline"}
              aria-busy={working || undefined}
              aria-disabled={busy || undefined}
              className="aria-disabled:opacity-50"
              onClick={() => {
                if (busy) return;
                setActive(format);
                void download(
                  `/api/restorations/${encodeURIComponent(restorationId)}/download?format=${format}`,
                  `photo-restored.${DOWNLOAD_EXTENSIONS[format]}`,
                );
              }}
            >
              {working ? (
                <DecorativeSpinner />
              ) : (
                <DownloadIcon aria-hidden="true" />
              )}
              {LABELS[format]}
            </Button>
          );
        })}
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
    </div>
  );
}
