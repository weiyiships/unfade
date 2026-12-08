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
        <a
          key={format}
          href={`/api/restorations/${encodeURIComponent(restorationId)}/download?format=${format}`}
          download
          className="border-foreground/30 text-foreground focus-visible:outline-foreground flex min-h-11 items-center justify-center rounded-lg border px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          {LABELS[format]}
        </a>
      ))}
    </div>
  );
}
