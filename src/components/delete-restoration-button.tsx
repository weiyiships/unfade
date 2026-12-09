"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Trash2Icon } from "lucide-react";
import { useAnnounceDeleted } from "./deletion-status";
import { Button } from "./ui/button";

type Step = "idle" | "confirming" | "deleting" | "failed";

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
      <Button
        ref={startRef}
        variant="outline"
        aria-label={`Delete ${label}`}
        onClick={() => goTo("confirming")}
        className="self-start"
      >
        <Trash2Icon aria-hidden="true" />
        Delete
      </Button>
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
        <Button
          variant="destructive"
          onClick={confirmDelete}
          disabled={deleting}
        >
          {deleting ? "Deleting…" : "Yes, delete"}
        </Button>
        <Button
          ref={cancelRef}
          variant="outline"
          onClick={() => goTo("idle")}
          disabled={deleting}
        >
          Cancel
        </Button>
      </div>
      {step === "failed" && (
        <p role="alert" className="text-destructive">
          Couldn&apos;t delete this photo. Try again.
        </p>
      )}
    </div>
  );
}
