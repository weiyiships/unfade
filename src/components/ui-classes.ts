/**
 * Shared Tailwind class strings, so buttons, cards, and labels look the same
 * on every page. They use only the theme tokens from globals.css.
 */

export const focusRing =
  "focus-visible:outline-accent focus-visible:outline-2 focus-visible:outline-offset-2";

const buttonBase = `inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${focusRing}`;

/** The one main action on a screen: Restore, Choose a photo, Log in. */
export const primaryButton = `${buttonBase} bg-accent text-accent-foreground hover:bg-accent-hover`;

/** Every other action: Try again, Cancel, downloads. */
export const secondaryButton = `${buttonBase} border-border bg-surface text-foreground hover:bg-surface-muted border`;

/** A raised panel on the page background. */
export const card = "border-border bg-surface rounded-2xl border shadow-sm";

/** Small uppercase label above a section, e.g. "Restoration options". */
export const eyebrow =
  "text-muted text-xs font-semibold tracking-wider uppercase";

/** A text link inside a sentence or below a heading. */
export const textLink = `text-foreground font-medium underline underline-offset-4 hover:text-accent rounded-sm ${focusRing}`;

/** A text field. */
export const input = `border-border bg-surface aria-[invalid=true]:border-danger min-h-11 rounded-xl border px-3 text-base ${focusRing}`;

/** Error box for role="alert" messages. */
export const alertBox =
  "border-danger/40 bg-danger/5 text-danger flex flex-col gap-3 rounded-xl border p-3 text-sm";
