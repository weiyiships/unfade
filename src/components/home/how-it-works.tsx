import { cn } from "@/lib/utils";

// FR-1 (formats, size, camera), FR-3 and FR-4 (options, comparison), and
// FR-5 (PNG or JPEG at full resolution).
const STEPS = [
  {
    title: "Upload a photo",
    text: "Drag in a JPEG, PNG, or WebP up to 10 MB, or take one with your phone.",
  },
  {
    title: "Choose restoration",
    text: "Pick what to fix: general repair, faces, color, or upscaling. Then compare before and after.",
  },
  {
    title: "Download your restored photo",
    text: "Save it as PNG or JPEG at the full restored resolution.",
  },
];

/** Three numbered steps from upload to download. */
export function HowItWorks({ className }: { className?: string }) {
  return (
    <section
      id="how-it-works"
      aria-labelledby="how-it-works-heading"
      className={cn("flex scroll-mt-20 flex-col gap-8", className)}
    >
      <div className="flex flex-col gap-2">
        <h2
          id="how-it-works-heading"
          className="text-2xl font-semibold tracking-tight md:text-3xl"
        >
          How it works
        </h2>
        <p className="text-muted-foreground max-w-prose">
          Three steps, and no editing skills needed.
        </p>
      </div>
      <ol className="grid gap-4 md:grid-cols-3">
        {STEPS.map(({ title, text }, index) => (
          <li key={title} className="flex flex-col gap-3 rounded-xl border p-6">
            <span
              aria-hidden="true"
              className="text-muted-foreground font-mono text-xs tabular-nums"
            >
              {String(index + 1).padStart(2, "0")}
            </span>
            <h3 className="font-medium">{title}</h3>
            <p className="text-muted-foreground text-sm">{text}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
