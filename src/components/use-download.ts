"use client";

import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { DOWNLOAD_MESSAGES } from "@/lib/domain/upload-messages";

const errorSchema = z.object({ error: z.object({ message: z.string() }) });

/**
 * A saved object URL is freed when the next download is saved, when the page
 * using it unmounts, or after this long, whichever comes first. Freeing it
 * right after the click can race the browser starting to read it.
 */
const REVOKE_AFTER_MS = 60_000;

/** What the download route answers with when it works. */
const IMAGE_TYPES = ["image/png", "image/jpeg"];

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
  const savedRef = useRef<{ url: string; timer: number } | null>(null);

  /** Frees the object URL of the last saved file, if any. */
  function release() {
    const last = savedRef.current;
    if (!last) return;
    window.clearTimeout(last.timer);
    URL.revokeObjectURL(last.url);
    savedRef.current = null;
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      release();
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
        // A 200 that isn't an image (say, a proxy's sign-in page) isn't saved.
        const type = (response.headers.get("content-type") ?? "")
          .split(";")[0]
          .trim()
          .toLowerCase();
        if (!IMAGE_TYPES.includes(type)) return fail(DOWNLOAD_MESSAGES.failed);
        blob = await response.blob();
      } catch {
        const offline =
          typeof navigator !== "undefined" && navigator.onLine === false;
        return fail(
          offline ? DOWNLOAD_MESSAGES.offline : DOWNLOAD_MESSAGES.unfinished,
        );
      }
      release();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download =
        fileNameFrom(response.headers.get("content-disposition")) ??
        fallbackName;
      document.body.append(link);
      link.click();
      link.remove();
      savedRef.current = {
        url: objectUrl,
        timer: window.setTimeout(release, REVOKE_AFTER_MS),
      };
      return true;
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  }

  return { busy, error, download, clearError: () => setError(null) };
}
