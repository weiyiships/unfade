import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { cn } from "@/lib/utils";

// Only what the product does today: FR-1 (formats, no account), FR-2 and
// PRD §8 (progress, retry, slower self-hosted restores), FR-5 (downloads),
// FR-6 and the footer's privacy text (who sees photos, the 24-hour cleanup,
// deleting).
const QUESTIONS = [
  {
    q: "Do I need an account?",
    a: "No. You can upload, restore, and download without one. With an account, your restorations are saved under My photos so you can open and download them later without running them again.",
  },
  {
    q: "Who can see my photos?",
    a: "Only you. Your photos are used only to restore them.",
  },
  {
    q: "How long are my photos kept?",
    a: "Photos restored without an account are deleted at the first daily cleanup after 24 hours. With an account, they stay in My photos until you delete them, which removes both the original and the restored image.",
  },
  {
    q: "Which files can I upload?",
    a: "JPEG, PNG, and WebP photos up to 10 MB. On a phone you can also take a photo.",
  },
  {
    q: "How long does a restoration take?",
    a: "It depends on the photo and the options you choose. Some finish in about a minute; large photos with several options can take a few minutes. The page shows progress while it works, and you can retry without uploading again if something fails.",
  },
  {
    q: "What can I download?",
    a: "The restored photo as PNG or JPEG, at its full restored resolution.",
  },
];

/** Short answers about accounts, privacy, files, and timing. */
export function HomeFaq({ className }: { className?: string }) {
  return (
    <section
      id="faq"
      aria-labelledby="faq-heading"
      className={cn(
        "grid scroll-mt-20 gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]",
        className,
      )}
    >
      <div className="flex flex-col gap-2">
        <h2
          id="faq-heading"
          className="text-2xl font-semibold tracking-tight md:text-3xl"
        >
          Questions
        </h2>
        <p className="text-muted-foreground max-w-prose">
          About privacy, files, and accounts.
        </p>
      </div>
      <Accordion type="single" collapsible className="border-t">
        {QUESTIONS.map(({ q, a }) => (
          <AccordionItem key={q} value={q} className="border-b">
            <AccordionTrigger className="py-4 text-base">{q}</AccordionTrigger>
            <AccordionContent className="text-muted-foreground pb-4 text-sm">
              <p className="max-w-prose">{a}</p>
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </section>
  );
}
