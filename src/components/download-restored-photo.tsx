import { DownloadIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DOWNLOAD_FORMATS } from "@/lib/validation/download";

const LABELS = { png: "Download PNG", jpeg: "Download JPEG" } as const;

/**
 * PNG and JPEG download links for a restored photo (PRD FR-5, #14). Plain
 * links: the owner-checked route sends `Content-Disposition: attachment`
 * with the file name, so no JavaScript is needed.
 */
export function DownloadRestoredPhoto({
  restorationId,
}: {
  restorationId: string;
}) {
  return (
    <div
      role="group"
      aria-label="Download restored photo"
      className="grid grid-cols-2 gap-2"
    >
      {DOWNLOAD_FORMATS.map((format) => (
        <Button
          key={format}
          asChild
          variant={format === "png" ? "default" : "outline"}
        >
          <a
            href={`/api/restorations/${encodeURIComponent(restorationId)}/download?format=${format}`}
            download
          >
            <DownloadIcon aria-hidden="true" />
            {LABELS[format]}
          </a>
        </Button>
      ))}
    </div>
  );
}
