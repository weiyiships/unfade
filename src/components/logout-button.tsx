"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/** Logs out (FR-7) and re-renders the page as a visitor. */
export function LogoutButton() {
  const router = useRouter();
  const [sending, setSending] = useState(false);

  async function logOut() {
    setSending(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      setSending(false);
      router.push("/");
      router.refresh();
    }
  }

  return (
    <button
      type="button"
      onClick={logOut}
      disabled={sending}
      className="focus-visible:outline-foreground min-h-11 rounded-lg px-3 text-sm font-medium underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"
    >
      Log out
    </button>
  );
}
