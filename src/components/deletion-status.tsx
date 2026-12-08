"use client";

import { createContext, type ReactNode, useContext, useState } from "react";

const AnnounceDeleted = createContext<(() => void) | null>(null);

/**
 * Wraps a list whose entries can be deleted (#17). A deleted entry takes its
 * focused button with it, so this moves focus to `focusTargetId` (give it
 * `tabIndex={-1}`) and announces the delete in a polite status region. It sits
 * outside the list, so its state survives the `router.refresh()` that
 * removes the entry.
 */
export function DeletionStatusProvider({
  focusTargetId,
  children,
}: {
  focusTargetId: string;
  children: ReactNode;
}) {
  const [message, setMessage] = useState("");

  function announceDeleted() {
    document.getElementById(focusTargetId)?.focus();
    setMessage("Photo deleted.");
  }

  return (
    <AnnounceDeleted.Provider value={announceDeleted}>
      {children}
      <p role="status" className="sr-only">
        {message}
      </p>
    </AnnounceDeleted.Provider>
  );
}

/** The announcer from the nearest provider, or null outside one. */
export function useAnnounceDeleted(): (() => void) | null {
  return useContext(AnnounceDeleted);
}
