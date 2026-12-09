import {
  EraserIcon,
  type LucideIcon,
  PaletteIcon,
  ScanFaceIcon,
  ScalingIcon,
} from "lucide-react";
import { PhotoUploader } from "@/components/photo-uploader";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  OPTION_DESCRIPTIONS,
  OPTION_LABELS,
  PIPELINE_ORDER,
  type StepKind,
} from "@/lib/domain/restoration-options";

const OPTION_ICONS: Record<StepKind, LucideIcon> = {
  restore: EraserIcon,
  faces: ScanFaceIcon,
  colorize: PaletteIcon,
  upscale: ScalingIcon,
};

/** Upload an old photo to restore it (#8, US-1). No account needed. */
export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-10 px-4 py-8 md:py-12">
      <div className="grid items-start gap-8 lg:grid-cols-[1fr_26rem]">
        <div className="flex flex-col gap-2 lg:pt-6">
          <h1 className="text-3xl font-semibold tracking-tight text-balance md:text-4xl">
            Bring an old photo back
          </h1>
          <p className="text-muted-foreground max-w-prose text-base">
            Upload a faded, blurry, or scratched photo and restore it in your
            browser. No account needed.
          </p>
        </div>
        <Card>
          <CardHeader>
            <CardTitle>Upload a photo</CardTitle>
            <CardDescription>
              You&apos;ll choose what to fix on the next screen.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <PhotoUploader />
          </CardContent>
        </Card>
      </div>

      <section
        aria-labelledby="options-heading"
        className="flex flex-col gap-4"
      >
        <h2
          id="options-heading"
          className="text-lg font-semibold tracking-tight"
        >
          What it can fix
        </h2>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {PIPELINE_ORDER.map((kind) => {
            const Icon = OPTION_ICONS[kind];
            return (
              <li
                key={kind}
                className="flex flex-col gap-2 rounded-lg border p-4"
              >
                <Icon
                  className="text-muted-foreground size-4"
                  aria-hidden="true"
                />
                <span className="text-sm font-medium">
                  {OPTION_LABELS[kind]}
                </span>
                <span className="text-muted-foreground text-sm">
                  {OPTION_DESCRIPTIONS[kind]}
                </span>
              </li>
            );
          })}
        </ul>
      </section>
    </main>
  );
}
