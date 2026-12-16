"use client";

import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { DOWNLOAD_MESSAGES } from "@/lib/domain/upload-messages";

const errorSchema = z.object({ error: z.object({ message: z.string() }) });

/** Long enough for the browser to start reading the object URL. */
const REVOKE_AFTER_MS = 1000;

/**
 * The file name in a `Content-Disposition` header: the exact UTF-8
 * `filename*` if there is one, else the ASCII `filename`. Null if neither.
 */
function fileNameFrom(header: string | null): string | null {
  if (!header) return null;
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(header)?.[1];
  if (encoded) {
    try {
      return decodeURIComponent(encoded.trim());
    } catch {
      // Fall through to the ASCII name.
    }
  }
  return /filename="([^"]*)"/i.exec(header)?.[1] || null;
}

/** The text for a failed download response, from its status and body. */
async function failureMessage(response: Response): Promise<string> {
  if (response.status === 404) return DOWNLOAD_MESSAGES.unavailable;
  if (response.status === 400) {
    const body: unknown = await response.json().catch(() => null);
    const parsed = errorSchema.safeParse(body);
    if (parsed.success) return parsed.data.error.message;
  }
  return DOWNLOAD_MESSAGES.failed;
}

/**
 * Downloads a restored photo with `fetch` so a failure can be shown in the
 * page (#126) instead of leaving a dead link. The server still names the
 * file (its `Content-Disposition`) and sends the full-resolution bytes; this
 * only hands them to the browser's save step.
 */
export function useDownload() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  /** Resolves true once the file was handed to the browser. */
  async function download(url: string, fallbackName: string): Promise<boolean> {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    const fail = (message: string) => {
      if (mountedRef.current) setError(message);
      return false;
    };
    try {
      let response: Response;
      let blob: Blob;
      try {
        response = await fetch(url);
        if (!response.ok) return fail(await failureMessage(response));
        blob = await response.blob();
      } catch {
        const offline =
          typeof navigator !== "undefined" && navigator.onLine === false;
        return fail(
          offline ? DOWNLOAD_MESSAGES.offline : DOWNLOAD_MESSAGES.failed,
        );
      }
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download =
        fileNameFrom(response.headers.get("content-disposition")) ??
        fallbackName;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), REVOKE_AFTER_MS);
      return true;
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  }

  return { busy, error, download, clearError: () => setError(null) };
}
