"use client";

import { upload } from "@vercel/blob/client";
import { useRouter } from "next/navigation";
import { type DragEvent, useEffect, useId, useRef, useState } from "react";
import { z } from "zod";
import {
  ALLOWED_UPLOAD_TYPES,
  validateUpload,
} from "@/lib/domain/upload-validation";
import { newUploadPathname } from "@/lib/validation/upload";
import { readImageSize } from "./read-image-size";
import { alertBox, primaryButton, secondaryButton } from "./ui-classes";

type Size = { width: number; height: number };

type State =
  | { phase: "idle" }
  | { phase: "invalid"; message: string }
  | { phase: "uploading"; previewUrl: string; percent: number }
  | {
      phase: "failed";
      previewUrl: string;
      message: string;
      retry: { file: File; size: Size } | null;
    }
  | { phase: "done"; previewUrl: string };

const UPLOAD_FAILED =
  "Your upload didn't finish. Check your connection and try again.";
const UNREADABLE =
  "We couldn't read this photo. Please choose a JPEG, PNG, or WebP file.";
const ONE_AT_A_TIME = "Please choose one photo at a time.";

const savedSchema = z.object({ photo: z.object({ id: z.uuid() }) });
const errorSchema = z.object({ error: z.object({ message: z.string() }) });

/**
 * Pick or drop one photo, preview it, upload it straight to private Blob
 * storage, and open it for restoring (#8, FR-1). Image bytes never pass
 * through our server: only a token request and a small JSON save do.
 */
export function PhotoUploader() {
  const router = useRouter();
  const inputId = useId();
  const hintId = useId();
  const [state, setState] = useState<State>({ phase: "idle" });
  const [dragging, setDragging] = useState(false);
  const previewRef = useRef<string | null>(null);
  const busy = state.phase === "uploading" || state.phase === "done";

  useEffect(
    () => () => {
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    },
    [],
  );

  function showPreview(file: File): string {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    previewRef.current = URL.createObjectURL(file);
    return previewRef.current;
  }

  async function choose(file: File) {
    const check = validateUpload({ contentType: file.type, size: file.size });
    if (!check.ok) {
      setState({ phase: "invalid", message: check.message });
      return;
    }
    let size: Size;
    try {
      size = await readImageSize(file);
    } catch {
      setState({ phase: "invalid", message: UNREADABLE });
      return;
    }
    await send(file, size, showPreview(file));
  }

  async function send(file: File, size: Size, previewUrl: string) {
    const type = ALLOWED_UPLOAD_TYPES.find((t) => t === file.type);
    if (!type) return;
    const failed = (message: string, canRetry: boolean) =>
      setState({
        phase: "failed",
        previewUrl,
        message,
        retry: canRetry ? { file, size } : null,
      });

    setState({ phase: "uploading", previewUrl, percent: 0 });
    // A fresh pathname every attempt, so a half-finished blob is never reused.
    const pathname = newUploadPathname(type);
    try {
      await upload(pathname, file, {
        access: "private",
        handleUploadUrl: "/api/uploads",
        contentType: type,
        onUploadProgress: ({ percentage }) =>
          setState({
            phase: "uploading",
            previewUrl,
            percent: Math.round(percentage),
          }),
      });
    } catch {
      failed(UPLOAD_FAILED, true);
      return;
    }

    let response: Response;
    try {
      response = await fetch("/api/photos", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ pathname, fileName: file.name, ...size }),
      });
    } catch {
      failed(UPLOAD_FAILED, true);
      return;
    }
    const body: unknown = await response.json().catch(() => null);
    const saved = savedSchema.safeParse(body);
    if (!response.ok || !saved.success) {
      const error = errorSchema.safeParse(body);
      failed(
        error.success ? error.data.error.message : UPLOAD_FAILED,
        response.status >= 500 || !error.success,
      );
      return;
    }
    setState({ phase: "done", previewUrl });
    router.push(`/photos/${saved.data.photo.id}`);
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    if (busy) return;
    const files = event.dataTransfer.files;
    if (files.length > 1) {
      setState({ phase: "invalid", message: ONE_AT_A_TIME });
      return;
    }
    if (files[0]) void choose(files[0]);
  }

  const previewUrl = "previewUrl" in state ? state.previewUrl : null;

  return (
    <div className="flex w-full flex-col gap-4">
      <div
        data-testid="drop-zone"
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={`flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed px-4 py-8 text-center transition-colors ${
          dragging
            ? "border-accent bg-accent-soft"
            : "border-border bg-surface-muted"
        }`}
      >
        <span
          aria-hidden="true"
          className="border-border bg-surface text-accent flex size-12 items-center justify-center rounded-full border shadow-sm"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="size-5"
          >
            <path d="M12 16V4m0 0l-4 4m4-4l4 4M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2" />
          </svg>
        </span>
        <p className="text-base font-semibold">Drag a photo here, or</p>
        <label
          htmlFor={inputId}
          className={`${primaryButton} has-[:focus-visible]:outline-accent has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 ${
            busy ? "cursor-not-allowed opacity-50" : "cursor-pointer"
          }`}
        >
          Choose a photo
          <input
            id={inputId}
            type="file"
            accept={ALLOWED_UPLOAD_TYPES.join(",")}
            aria-describedby={hintId}
            disabled={busy}
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              // Clear it so choosing the same file again still fires.
              event.target.value = "";
              if (file) void choose(file);
            }}
          />
        </label>
        <p id={hintId} className="text-muted text-sm">
          JPEG, PNG, or WebP, up to 10 MB. On a phone you can also take a photo.
        </p>
      </div>

      {previewUrl && (
        // A plain img: the preview is a local object URL, not a server image.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={previewUrl}
          alt="Your photo"
          className="border-border bg-surface-muted h-auto max-h-96 w-full rounded-xl border object-contain"
        />
      )}

      {state.phase === "uploading" && (
        // Visual only: the status line below announces the same percentage.
        <div
          aria-hidden="true"
          className="bg-surface-muted h-1.5 w-full overflow-hidden rounded-full"
        >
          <div
            className="bg-accent h-full rounded-full transition-[width]"
            style={{ width: `${state.percent}%` }}
          />
        </div>
      )}

      <p role="status" aria-live="polite" className="text-muted text-sm">
        {state.phase === "uploading" && `Uploading… ${state.percent}%`}
        {state.phase === "done" && "Uploaded. Opening your photo…"}
      </p>

      {(state.phase === "invalid" || state.phase === "failed") && (
        <div role="alert" className={alertBox}>
          <p>{state.message}</p>
          {state.phase === "failed" && state.retry && (
            <button
              type="button"
              className={`${secondaryButton} self-start`}
              onClick={() => {
                const { retry } = state;
                if (retry) void send(retry.file, retry.size, state.previewUrl);
              }}
            >
              Try again
            </button>
          )}
        </div>
      )}
    </div>
  );
}
