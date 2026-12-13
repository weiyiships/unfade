import {
  type LucideIcon,
  ShieldCheckIcon,
  SparklesIcon,
  UserRoundIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

type Point = { icon: LucideIcon; title: string; text: string };

// Each line restates something the product already promises: the footer's
// privacy text (PRD §8, FR-6), the four restoration options (FR-3), and
// restoring without an account (FR-1).
const POINTS: Point[] = [
  {
    icon: ShieldCheckIcon,
    title: "Private by default",
    text: "Only you can see your photos, and they're used only to restore them.",
  },
  {
    icon: SparklesIcon,
    title: "AI restoration",
    text: "Repair damage, sharpen faces, add color, and upscale.",
  },
  {
    icon: UserRoundIcon,
    title: "No account needed",
    text: "Restore and download right away. Sign up only to keep a history.",
  },
];

/** Three quiet promises under the upload area. */
export function TrustRow({ className }: { className?: string }) {
  return (
    <ul
      aria-label="Why Unfade"
      className={cn("grid gap-6 border-y py-8 sm:grid-cols-3", className)}
    >
      {POINTS.map(({ icon: Icon, title, text }) => (
        <li key={title} className="flex gap-3">
          <span className="text-foreground flex size-8 shrink-0 items-center justify-center rounded-md border">
            <Icon className="size-4" aria-hidden="true" />
          </span>
          <div className="flex flex-col gap-0.5">
            <span className="text-sm font-medium">{title}</span>
            <span className="text-muted-foreground text-sm">{text}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}
