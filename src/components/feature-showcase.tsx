import type { StaticImageData } from "next/image";
import colorizeAfter from "@/assets/showcase/colorize-after.webp";
import colorizeBefore from "@/assets/showcase/colorize-before.webp";
import facesAfter from "@/assets/showcase/faces-after.webp";
import facesBefore from "@/assets/showcase/faces-before.webp";
import restoreAfter from "@/assets/showcase/restore-after.webp";
import restoreBefore from "@/assets/showcase/restore-before.webp";
import upscaleAfter from "@/assets/showcase/upscale-after.webp";
import upscaleBefore from "@/assets/showcase/upscale-before.webp";
import { AutoCompare } from "@/components/auto-compare";
import { AutoCompareGroup } from "@/components/auto-compare-group";
import {
  OPTION_DESCRIPTIONS,
  PIPELINE_ORDER,
  type StepKind,
} from "@/lib/domain/restoration-options";

type Example = {
  title: string;
  before: StaticImageData;
  after: StaticImageData;
  /** What the photo shows before and after; the alt text adds the rest. */
  subject: [before: string, after: string];
};

// The pictures are AI-generated illustrations, not output from Unfade's
// restoration models, so the alt text says so.
const EXAMPLES: Record<StepKind, Example> = {
  restore: {
    title: "Repair damage",
    before: restoreBefore,
    after: restoreAfter,
    subject: ["a torn, cracked portrait", "the same portrait, repaired"],
  },
  faces: {
    title: "Sharpen faces",
    before: facesBefore,
    after: facesAfter,
    subject: ["a blurry, creased portrait", "the same face, sharpened"],
  },
  colorize: {
    title: "Add color",
    before: colorizeBefore,
    after: colorizeAfter,
    subject: ["a black-and-white portrait", "the same portrait in color"],
  },
  upscale: {
    title: "Upscale",
    before: upscaleBefore,
    after: upscaleAfter,
    subject: ["a pixelated portrait", "the same portrait, in fine detail"],
  },
};

// Two columns at every width. From lg the grid shares the 1200px container
// with the 30rem upload card (24px gap), and tiles are 16px apart, so a tile
// is 324px wide at 1200px and up; below lg the grid is full width.
const SIZES =
  "(min-width: 1200px) 324px, (min-width: 1024px) calc(50vw - 276px), calc(50vw - 24px)";

/**
 * A 2×2 grid of illustrative before/after examples, one per option. The
 * tiles take turns: one reveal plays at a time (AutoCompareGroup).
 */
export function FeatureShowcase() {
  return (
    <section aria-labelledby="showcase-heading">
      <h2 id="showcase-heading" className="sr-only">
        What Unfade can fix
      </h2>
      <AutoCompareGroup className="grid grid-cols-2 gap-x-4 gap-y-6">
        {PIPELINE_ORDER.map((kind) => {
          const { title, before, after, subject } = EXAMPLES[kind];
          return (
            <li key={kind} className="flex min-w-0 flex-col">
              <AutoCompare
                before={before}
                after={after}
                beforeAlt={`Illustrative example, before: ${subject[0]}`}
                afterAlt={`Illustrative example, after: ${subject[1]}`}
                label={title}
                sizes={SIZES}
              />
              <h3 className="mt-3 text-sm font-medium">{title}</h3>
              <p className="text-muted-foreground mt-1 text-sm leading-snug">
                {OPTION_DESCRIPTIONS[kind]}
              </p>
            </li>
          );
        })}
      </AutoCompareGroup>
    </section>
  );
}
