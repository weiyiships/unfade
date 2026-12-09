import { describeOptions } from "@/lib/domain/restoration-options";
import type { RestorationOptions } from "@/lib/validation/restoration-options";

// Rendered on the server, which doesn't know the viewer's time zone, so the
// date is pinned to UTC to stay the same on every render (#16 plan).
const dateFormat = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeZone: "UTC",
});

/** A restoration's date as the summary shows it, e.g. "Nov 20, 2026". */
export function formatRestorationDate(date: Date): string {
  return dateFormat.format(date);
}

/** The options a restoration used and when it ran (FR-6). */
export function RestorationSummary({
  options,
  createdAt,
}: {
  options: RestorationOptions | null;
  createdAt: Date;
}) {
  return (
    <div className="flex flex-col gap-1 text-sm">
      <p className="font-medium">
        {options ? describeOptions(options).join(" · ") : "Options unavailable"}
      </p>
      <p className="text-muted-foreground">
        <time dateTime={createdAt.toISOString()}>
          {formatRestorationDate(createdAt)}
        </time>
      </p>
    </div>
  );
}
