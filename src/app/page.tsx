import { PhotoUploader } from "@/components/photo-uploader";
import { card, eyebrow } from "@/components/ui-classes";
import {
  OPTION_DESCRIPTIONS,
  OPTION_LABELS,
  PIPELINE_ORDER,
} from "@/lib/domain/restoration-options";

const STEPS = [
  ["Upload", "Choose a scanned or phone photo of an old print."],
  ["Pick what to fix", "Repair, sharpen faces, add color, or enlarge."],
  ["Compare and download", "Slide between before and after, then save it."],
] as const;

/** Upload an old photo to restore it (#8, US-1). No account needed. */
export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-12 p-4 sm:p-8">
      <section className="grid items-center gap-8 lg:grid-cols-[1fr_28rem]">
        <div className="flex flex-col gap-4">
          <p className={eyebrow}>AI photo restoration</p>
          <h1 className="text-4xl font-bold tracking-tight text-balance sm:text-5xl">
            Bring an old photo back
          </h1>
          <p className="text-muted max-w-prose text-lg">
            Upload a faded, blurry, or scratched photo and restore it in your
            browser. No account needed.
          </p>
        </div>
        <div className={`${card} p-4 sm:p-6`}>
          <PhotoUploader />
        </div>
      </section>

      <section aria-labelledby="how-heading" className="flex flex-col gap-4">
        <h2 id="how-heading" className={eyebrow}>
          How it works
        </h2>
        <ol className="grid gap-3 sm:grid-cols-3">
          {STEPS.map(([title, text], index) => (
            <li key={title} className={`${card} flex gap-3 p-4`}>
              <span
                aria-hidden="true"
                className="bg-accent-soft text-foreground flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-bold"
              >
                {index + 1}
              </span>
              <span className="flex flex-col gap-1">
                <span className="font-semibold">{title}</span>
                <span className="text-muted text-sm">{text}</span>
              </span>
            </li>
          ))}
        </ol>
      </section>

      <section
        aria-labelledby="options-heading"
        className="flex flex-col gap-4"
      >
        <h2 id="options-heading" className={eyebrow}>
          What it can fix
        </h2>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {PIPELINE_ORDER.map((kind) => (
            <li key={kind} className={`${card} flex flex-col gap-1 p-4`}>
              <span className="font-semibold">{OPTION_LABELS[kind]}</span>
              <span className="text-muted text-sm">
                {OPTION_DESCRIPTIONS[kind]}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
