/** The Unfade logo mark: a photo with a sun half faded in. Decorative. */
export function BrandMark({ className = "size-7" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <rect width="32" height="32" rx="9" className="fill-accent" />
      <rect
        x="7"
        y="8"
        width="18"
        height="16"
        rx="3"
        fill="none"
        strokeWidth="2"
        className="stroke-accent-foreground"
      />
      <circle cx="13" cy="14" r="2.5" className="fill-accent-foreground" />
      <path
        d="M8 22l5-5 3.5 3.5L20 17l4 4.5"
        fill="none"
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
        className="stroke-accent-foreground"
      />
    </svg>
  );
}
