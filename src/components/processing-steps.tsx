import {
  CircleCheckIcon,
  CircleDashedIcon,
  CircleIcon,
  CircleXIcon,
  Loader2Icon,
  type LucideIcon,
} from "lucide-react";
import type {
  ProcessingStepItem,
  StepStatus,
} from "@/lib/domain/processing-steps";
import { cn } from "@/lib/utils";

type ProcessingStepsProps = {
  /** From `useRestoreWorkspace().steps`. Renders nothing when empty. */
  steps: ProcessingStepItem[];
  /** From `useRestoreWorkspace().stage`. */
  stage: string;
  /**
   * Make the stage line a polite live region (default). Pass false when
   * another status region already announces progress.
   */
  announce?: boolean;
  className?: string;
};

const STATUS_DISPLAY: Record<
  StepStatus,
  { text: string; icon: LucideIcon; className: string }
> = {
  queued: {
    text: "Queued",
    icon: CircleIcon,
    className: "text-muted-foreground",
  },
  processing: {
    text: "In progress",
    icon: Loader2Icon,
    className: "animate-spin text-foreground motion-reduce:animate-none",
  },
  completed: {
    text: "Completed",
    icon: CircleCheckIcon,
    className: "text-foreground",
  },
  failed: {
    text: "Failed",
    icon: CircleXIcon,
    className: "text-destructive",
  },
};

/**
 * The selected restoration steps and where each stands (#73). Statuses come
 * only from what the provider really reports; a null status shows the step
 * without one. Indeterminate only: no percentages or time estimates.
 */
export function ProcessingSteps({
  steps,
  stage,
  announce = true,
  className,
}: ProcessingStepsProps) {
  if (steps.length === 0) return null;
  return (
    <div className={cn("flex flex-col gap-2 text-sm", className)}>
      <p
        className="font-medium"
        {...(announce ? { "aria-live": "polite" as const } : {})}
      >
        {stage}
      </p>
      <ol aria-label="Processing steps" className="flex flex-col gap-1.5">
        {steps.map((step) => {
          const display = step.status ? STATUS_DISPLAY[step.status] : null;
          const Icon = display?.icon ?? CircleDashedIcon;
          return (
            <li key={step.kind} className="flex items-center gap-2">
              <Icon
                aria-hidden="true"
                data-status={step.status ?? "unknown"}
                className={cn(
                  "size-4 shrink-0",
                  display?.className ?? "text-muted-foreground",
                )}
              />
              <span>{step.label}</span>
              {display && (
                <span
                  className={cn(
                    "ml-auto text-xs",
                    step.status === "failed"
                      ? "text-destructive"
                      : "text-muted-foreground",
                  )}
                >
                  {display.text}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
