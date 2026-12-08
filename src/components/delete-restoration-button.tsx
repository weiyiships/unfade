"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAnnounceDeleted } from "./deletion-status";

type Step = "idle" | "confirming" | "deleting" | "failed";

const button =
  "focus-visible:outline-foreground min-h-11 rounded-lg px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60";

/**
 * Deletes a restoration after an inline confirm step (FR-6, #17). The first
 * press only asks; the request goes out from "Yes, delete". A 404 means it's
 * already gone, so it counts as deleted. Afterwards it goes to `redirectTo`,
 * or refreshes the current page and, inside a `DeletionStatusProvider`,
 * moves focus and announces the delete.
 */
export function DeleteRestorationButton({
  restorationId,
  label,
  redirectTo,
}: {
  restorationId: string;
  /** What is deleted, for screen readers: "restored photo from Nov 20, 2026". */
  label: string;
  redirectTo?: string;
}) {
  const router = useRouter();
  const announceDeleted = useAnnounceDeleted();
  const [step, setStep] = useState<Step>("idle");
  const startRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  // Only move focus after the user acts, never on the first render.
  const moveFocus = useRef(false);

  useEffect(() => {
    if (!moveFocus.current) return;
    if (step === "confirming") cancelRef.current?.focus();
    if (step === "idle") startRef.current?.focus();
  }, [step]);

  function goTo(next: Step) {
    moveFocus.current = true;
    setStep(next);
  }

  async function confirmDelete() {
    setStep("deleting");
    let ok = false;
    try {
      const response = await fetch(`/api/restorations/${restorationId}`, {
        method: "DELETE",
      });
      ok = response.ok || response.status === 404;
    } catch {
      ok = false;
    }
    if (!ok) {
      setStep("failed");
      return;
    }
    if (redirectTo) {
      router.push(redirectTo);
      return;
    }
    // Move focus before the refresh removes this entry and its button.
    announceDeleted?.();
    router.refresh();
  }

  if (step === "idle") {
    return (
      <button
        ref={startRef}
        type="button"
        aria-label={`Delete ${label}`}
        onClick={() => goTo("confirming")}
        className={`${button} border-foreground/30 self-start border`}
      >
        Delete
      </button>
    );
  }

  const deleting = step === "deleting";
  const questionId = `delete-${restorationId}-question`;
  return (
    <div
      role="group"
      aria-labelledby={questionId}
      className="flex flex-col gap-2 self-start text-sm"
    >
      <p id={questionId}>
        Delete this restored photo? This can&apos;t be undone.
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={confirmDelete}
          disabled={deleting}
          className={`${button} bg-foreground text-background`}
        >
          {deleting ? "Deleting…" : "Yes, delete"}
        </button>
        <button
          ref={cancelRef}
          type="button"
          onClick={() => goTo("idle")}
          disabled={deleting}
          className={`${button} border-foreground/30 border`}
        >
          Cancel
        </button>
      </div>
      {step === "failed" && (
        <p role="alert">Couldn&apos;t delete this photo. Try again.</p>
      )}
    </div>
  );
}
