import { type ReactNode, useId } from "react";

/**
 * The workspace's right panel (#71): an `aside` named by its heading, a body
 * that scrolls on its own on `lg`, and a footer for the primary action, so
 * the action is always in view. Below `lg` the footer sticks to the bottom
 * of the screen while the panel is on it.
 *
 * Its children are the panel's sections (`AdjustmentsSection`); later panels
 * (processing steps, history) are more sections.
 */
export function AdjustmentsSidebar({
  title = "Adjustments",
  hideTitle = false,
  footer,
  children,
}: {
  title?: string;
  /** Keep the heading for screen readers only, when the first section shows it. */
  hideTitle?: boolean;
  /** The primary action, its status line, and anything that must stay in view. */
  footer?: ReactNode;
  children: ReactNode;
}) {
  const headingId = useId();
  return (
    <aside
      aria-labelledby={headingId}
      className="bg-background flex flex-col border-t lg:min-h-0 lg:w-80 lg:shrink-0 lg:border-t-0 lg:border-l"
    >
      <h2
        id={headingId}
        className={hideTitle ? "sr-only" : "px-4 pt-4 text-base font-semibold"}
      >
        {title}
      </h2>
      <div
        data-slot="adjustments-body"
        className="flex flex-col gap-6 p-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto"
      >
        {children}
      </div>
      {footer && (
        <div
          data-slot="adjustments-footer"
          className="bg-background sticky bottom-0 flex flex-col gap-3 border-t p-4"
        >
          {footer}
        </div>
      )}
    </aside>
  );
}

/** One section of the panel, with an optional small heading. */
export function AdjustmentsSection({
  title,
  children,
}: {
  title?: string;
  children: ReactNode;
}) {
  const headingId = useId();
  return (
    <section
      aria-labelledby={title ? headingId : undefined}
      className="flex flex-col gap-3"
    >
      {title && (
        <h3 id={headingId} className="text-sm font-medium">
          {title}
        </h3>
      )}
      {children}
    </section>
  );
}
