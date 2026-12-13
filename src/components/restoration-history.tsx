"use client";

import { ImageIcon, Redo2Icon, Undo2Icon } from "lucide-react";
import { useId } from "react";
import { ORIGINAL } from "@/lib/domain/restoration-history";
import { describeOptions } from "@/lib/domain/restoration-options";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import {
  HISTORY_MESSAGES,
  type RestorationHistoryController,
} from "./use-restoration-history";

export const HISTORY_COPY = {
  heading: "History",
  hint: "Undo, Redo, and Restore original change which result is shown. They don't rerun anything or change your adjustments; Reset adjustments does that.",
  loading: "Loading earlier results…",
  empty: "Each result you restore is kept here.",
  original: "Original",
  optionsUnavailable: "Options unavailable",
} as const;

// Rendered after the list loads in the browser, so the viewer's time zone.
const timeFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

/** A history entry's time as the list shows it, e.g. "Dec 12, 3:04 PM". */
export function formatHistoryTime(iso: string): string {
  return timeFormat.format(new Date(iso));
}

const itemClass = (selected: boolean) =>
  cn(
    "flex min-h-11 w-full flex-col items-start gap-0.5 rounded-lg border px-3 py-2 text-left text-sm outline-none transition-colors",
    "focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50",
    selected
      ? "border-primary bg-muted"
      : "border-border hover:bg-muted disabled:hover:bg-transparent",
  );

/**
 * The photo's results with Undo, Redo, and Restore original (#75). Choosing
 * an entry only changes which result is shown; it never starts a job.
 */
export function RestorationHistory({
  history,
  className,
}: {
  history: RestorationHistoryController;
  className?: string;
}) {
  const headingId = useId();
  const hintId = useId();
  const { entries, currentIndex, disabled } = history;

  return (
    <section
      aria-labelledby={headingId}
      className={cn("flex flex-col gap-3", className)}
    >
      <div className="flex flex-col gap-1">
        <h2 id={headingId} className="text-base font-medium">
          {HISTORY_COPY.heading}
        </h2>
        <p id={hintId} className="text-muted-foreground text-xs">
          {HISTORY_COPY.hint}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={history.undo}
          disabled={!history.canUndo}
          aria-describedby={hintId}
        >
          <Undo2Icon aria-hidden="true" />
          Undo
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={history.redo}
          disabled={!history.canRedo}
          aria-describedby={hintId}
        >
          <Redo2Icon aria-hidden="true" />
          Redo
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={history.restoreOriginal}
          disabled={!history.canRestoreOriginal}
          aria-describedby={hintId}
        >
          <ImageIcon aria-hidden="true" />
          Restore original
        </Button>
      </div>
      {history.loadState === "error" ? (
        <p role="alert" className="text-destructive text-sm">
          {HISTORY_MESSAGES.loadFailed}
        </p>
      ) : null}
      {history.loadState === "loading" && entries.length === 0 ? (
        <p className="text-muted-foreground text-sm">{HISTORY_COPY.loading}</p>
      ) : null}
      {history.loadState === "ready" && entries.length === 0 ? (
        <p className="text-muted-foreground text-sm">{HISTORY_COPY.empty}</p>
      ) : null}
      {entries.length > 0 ? (
        <ol aria-label="Results" className="flex flex-col gap-2">
          <li>
            <button
              type="button"
              className={itemClass(currentIndex === ORIGINAL)}
              aria-current={currentIndex === ORIGINAL ? "true" : undefined}
              disabled={disabled}
              onClick={history.restoreOriginal}
            >
              <span className="font-medium">{HISTORY_COPY.original}</span>
            </button>
          </li>
          {entries.map((entry, index) => {
            const selected = index === currentIndex;
            return (
              <li key={entry.id}>
                <button
                  type="button"
                  className={itemClass(selected)}
                  aria-current={selected ? "true" : undefined}
                  disabled={disabled}
                  onClick={() => history.select(entry.id)}
                >
                  <span className="font-medium">
                    {`Result ${index + 1}: `}
                    {entry.options
                      ? describeOptions(entry.options).join(" · ")
                      : HISTORY_COPY.optionsUnavailable}
                  </span>
                  <time
                    dateTime={entry.createdAt}
                    className="text-muted-foreground text-xs"
                  >
                    {formatHistoryTime(entry.createdAt)}
                  </time>
                </button>
              </li>
            );
          })}
        </ol>
      ) : null}
    </section>
  );
}
