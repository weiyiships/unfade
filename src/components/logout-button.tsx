"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";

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
    <Button variant="ghost" onClick={logOut} disabled={sending}>
      Log out
    </Button>
  );
}
