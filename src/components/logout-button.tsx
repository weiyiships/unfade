"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/** Logs out (FR-7) and re-renders the page as a visitor. */
export function LogoutButton({ className = "" }: { className?: string }) {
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
      className={`${className} disabled:opacity-60`}
    >
      Log out
    </button>
  );
}
