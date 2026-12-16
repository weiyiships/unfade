"use client";

import { upload } from "@vercel/blob/client";
import { CircleAlertIcon, UploadIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  type DragEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { z } from "zod";
import {
  fileTooLargeMessage,
  UPLOAD_MESSAGES,
} from "@/lib/domain/upload-messages";
import {
  ALLOWED_UPLOAD_TYPES,
  validateUpload,
} from "@/lib/domain/upload-validation";
import { formatFileSize } from "@/lib/format-file-size";
import { newUploadPathname } from "@/lib/validation/upload";
import { cn } from "@/lib/utils";
import { readImageSize } from "./read-image-size";
import { Button } from "./ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "./ui/empty";
import { Progress } from "./ui/progress";
import { DecorativeSpinner } from "./ui/spinner";

type Size = { width: number; height: number };

/** A chosen photo that passed the browser's checks. */
type Photo = { file: File; size: Size; previewUrl: string };

/**
 * One state at a time: either the drop zone (`idle`, maybe with the reason
 * the last file was refused) or the chosen photo's preview.
 */
type State =
  | { phase: "idle"; error: string | null }
  | { phase: "uploading"; photo: Photo; percent: number }
  | { phase: "failed"; photo: Photo; message: string; canRetry: boolean }
  | { phase: "done"; photo: Photo };

/** Save errors that need another file, so Try again would only repeat them. */
const NEEDS_ANOTHER_FILE = new Set([
  "unsupported_type",
  "file_too_large",
  "empty_file",
]);
const ONE_AT_A_TIME = "Please choose one photo at a time.";

const ACCEPT = ALLOWED_UPLOAD_TYPES.join(",");

const savedSchema = z.object({ photo: z.object({ id: z.uuid() }) });
const errorSchema = z.object({
  error: z.object({ code: z.string().optional(), message: z.string() }),
});

/**
 * Why `upload()` rejected, in words that claim only what is known. The Blob
 * client doesn't export its error classes (they're plain `Error`s), so the
 * messages are the only thing to tell them apart.
 *
 * The "service not available" text means Blob really answered or its host
 * was unreachable only because this upload is single-part (no `multipart`
 * option, pinned by a test). Only the multipart code turns a fetch
 * `TypeError` into that error; the single-part request rethrows the original
 * `TypeError` ("Failed to fetch", or "Network request failed" / "timed out"
 * from XHR). Those stay unknown while online: a blocker, a dropped request,
 * or a service problem look the same. If uploads ever go multipart, this
 * mapping must be revisited.
 */
function uploadErrorMessage(error: unknown): string {
  if (isOffline()) return UPLOAD_MESSAGES.offline;
  const text = error instanceof Error ? error.message : "";
  if (/blob service is currently not available|too many requests/i.test(text)) {
    return UPLOAD_MESSAGES.service_busy;
  }
  if (/failed to\s+retrieve the client token/i.test(text)) {
    return UPLOAD_MESSAGES.token_failed;
  }
  return UPLOAD_MESSAGES.upload_failed;
}

function isOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

/**
 * Pick or drop one photo, preview it, upload it straight to private Blob
 * storage, and open it for restoring (#8, FR-1). Image bytes never pass
 * through our server: only a token request and a small JSON save do.
 *
 * The drop zone and the preview never show together, and the uploader keeps
 * one height in every state so the page around it doesn't move. An upload
 * can be canceled (or replaced by a new photo) at any point before it is
 * saved; a canceled attempt is aborted and can no longer change the UI.
 */
export function PhotoUploader({ className }: { className?: string } = {}) {
  const router = useRouter();
  const hintId = useId();
  const [state, setState] = useState<State>({ phase: "idle", error: null });
  const [dragging, setDragging] = useState(false);
  const previewRef = useRef<string | null>(null);
  // Bumped by every new choice, cancel, and retry: an async step whose
  // attempt is no longer current must not touch state or navigate.
  const attemptRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const focusPickerRef = useRef(false);
  const done = state.phase === "done";

  useEffect(
    () => () => {
      abortRef.current?.abort();
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    },
    [],
  );

  /** Stops the current attempt, if any, and returns the new attempt's id. */
  function nextAttempt(): number {
    abortRef.current?.abort();
    abortRef.current = null;
    attemptRef.current += 1;
    return attemptRef.current;
  }

  function releasePreview() {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    previewRef.current = null;
  }

  function showPreview(file: File): string {
    releasePreview();
    previewRef.current = URL.createObjectURL(file);
    return previewRef.current;
  }

  /** Back to the drop zone, with an error or without one. */
  function reset(error: string | null = null) {
    releasePreview();
    setState({ phase: "idle", error });
  }

  /** Cancel or Remove: abort anything in flight and show the drop zone. */
  function clear() {
    nextAttempt();
    focusPickerRef.current = true;
    reset();
  }

  async function choose(file: File) {
    if (done) return;
    const attempt = nextAttempt();
    const check = validateUpload({ contentType: file.type, size: file.size });
    if (!check.ok) {
      reset(
        check.code === "file_too_large"
          ? fileTooLargeMessage(file.size)
          : check.message,
      );
      return;
    }
    let size: Size;
    try {
      size = await readImageSize(file);
    } catch {
      if (attempt === attemptRef.current) reset(UPLOAD_MESSAGES.invalid_image);
      return;
    }
    if (attempt !== attemptRef.current) return;
    await send({ file, size, previewUrl: showPreview(file) });
  }

  async function send(photo: Photo) {
    const { file, size } = photo;
    const type = ALLOWED_UPLOAD_TYPES.find((t) => t === file.type);
    if (!type) return;
    const attempt = nextAttempt();
    const controller = new AbortController();
    abortRef.current = controller;
    const current = () => attempt === attemptRef.current;
    const failed = (message: string, canRetry: boolean) => {
      if (current()) setState({ phase: "failed", photo, message, canRetry });
    };

    setState({ phase: "uploading", photo, percent: 0 });
    // A fresh pathname every attempt, so a half-finished blob is never reused.
    const pathname = newUploadPathname(type);
    try {
      await upload(pathname, file, {
        access: "private",
        handleUploadUrl: "/api/uploads",
        contentType: type,
        abortSignal: controller.signal,
        onUploadProgress: ({ percentage }) => {
          if (current()) {
            setState({
              phase: "uploading",
              photo,
              percent: Math.round(percentage),
            });
          }
        },
      });
    } catch (error) {
      // A canceled attempt rejects too; `failed` ignores it.
      failed(uploadErrorMessage(error), true);
      return;
    }
    if (!current()) return;

    let response: Response;
    try {
      response = await fetch("/api/photos", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ pathname, fileName: file.name, ...size }),
        signal: controller.signal,
      });
    } catch {
      failed(
        isOffline() ? UPLOAD_MESSAGES.offline : UPLOAD_MESSAGES.upload_failed,
        true,
      );
      return;
    }
    const body: unknown = await response.json().catch(() => null);
    if (!current()) return;
    const saved = savedSchema.safeParse(body);
    if (!response.ok || !saved.success) {
      const error = errorSchema.safeParse(body);
      // A 5xx is ours and may pass; a 4xx that names a bad file won't.
      failed(
        error.success
          ? error.data.error.message
          : UPLOAD_MESSAGES.upload_failed,
        response.status >= 500 ||
          !error.success ||
          !NEEDS_ANOTHER_FILE.has(error.data.error.code ?? ""),
      );
      return;
    }
    abortRef.current = null;
    setState({ phase: "done", photo });
    router.push(`/photos/${saved.data.photo.id}`);
  }

  function onDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    if (!done) setDragging(true);
  }

  function onDragLeave(event: DragEvent<HTMLDivElement>) {
    // Moving onto a child also fires dragleave; only leaving the box counts.
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setDragging(false);
    }
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    if (done) return;
    const files = event.dataTransfer.files;
    if (files.length > 1) {
      nextAttempt();
      reset(ONE_AT_A_TIME);
      return;
    }
    if (files[0]) void choose(files[0]);
  }

  /** The hidden file input. Each visible picker label wraps its own. */
  function fileInput(describedBy?: string) {
    return (
      <input
        ref={(element) => {
          if (element && focusPickerRef.current) {
            focusPickerRef.current = false;
            element.focus();
          }
        }}
        type="file"
        accept={ACCEPT}
        aria-describedby={describedBy}
        disabled={done}
        className="sr-only"
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Clear it so choosing the same file again still fires.
          event.target.value = "";
          if (file) void choose(file);
        }}
      />
    );
  }

  const status =
    state.phase === "uploading"
      ? "Uploading your photo…"
      : state.phase === "done"
        ? "Uploaded. Opening your photo…"
        : "";

  return (
    <div
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className={cn("flex min-h-80 w-full flex-col", className)}
    >
      <p role="status" aria-live="polite" className="sr-only">
        {status}
      </p>

      {state.phase === "idle" ? (
        <Empty
          data-testid="drop-zone"
          className={cn(
            "animate-in fade-in-0 border transition-colors duration-200",
            dragging ? "border-primary bg-muted" : "bg-muted/30",
          )}
        >
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <UploadIcon aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>Drag a photo here, or</EmptyTitle>
          </EmptyHeader>
          <EmptyContent>
            <Button
              asChild
              className="has-[:focus-visible]:ring-ring/50 cursor-pointer has-[:focus-visible]:ring-3"
            >
              <label>
                Choose a photo
                {fileInput(hintId)}
              </label>
            </Button>
            <EmptyDescription id={hintId}>
              JPEG, PNG, or WebP, up to 10 MB. On a phone you can also take a
              photo.
            </EmptyDescription>
            {state.error && (
              <p
                role="alert"
                className="text-destructive flex items-start gap-2 text-left text-sm"
              >
                <CircleAlertIcon
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0"
                />
                {state.error}
              </p>
            )}
          </EmptyContent>
        </Empty>
      ) : (
        <SelectedPhoto
          state={state}
          dragging={dragging}
          picker={fileInput()}
          onClear={clear}
          onRetry={() => void send(state.photo)}
        />
      )}
    </div>
  );
}

function SelectedPhoto({
  state,
  dragging,
  picker,
  onClear,
  onRetry,
}: {
  state: Exclude<State, { phase: "idle" }>;
  dragging: boolean;
  picker: ReactNode;
  onClear: () => void;
  onRetry: () => void;
}) {
  const { photo } = state;
  const done = state.phase === "done";
  const uploading = state.phase === "uploading";

  return (
    <div className="animate-in fade-in-0 flex flex-1 flex-col gap-3 duration-200">
      <div
        className={cn(
          "bg-muted/30 relative min-h-44 flex-1 overflow-hidden rounded-xl border transition-colors",
          dragging && "border-primary bg-muted",
        )}
      >
        {/* A plain img: the preview is a local object URL, not a server
            image. Absolutely placed, so the photo's shape never changes the
            box's height; object-contain shows it whole, uncropped. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={photo.previewUrl}
          alt="Your photo"
          className={cn(
            "absolute inset-0 size-full object-contain p-2 transition-opacity duration-200",
            (uploading || done) && "opacity-90",
          )}
        />
        {uploading && (
          <Progress
            value={state.percent}
            aria-label="Upload progress"
            className="absolute inset-x-0 bottom-0 rounded-none"
          />
        )}
      </div>

      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium" title={photo.file.name}>
            {photo.file.name}
          </p>
          <p className="text-muted-foreground text-xs tabular-nums">
            {formatFileSize(photo.file.size)} · {photo.size.width} ×{" "}
            {photo.size.height}
          </p>
        </div>
        <Button
          asChild
          variant="outline"
          size="sm"
          className={cn(
            "has-[:focus-visible]:ring-ring/50 has-[:focus-visible]:ring-3",
            done ? "pointer-events-none opacity-50" : "cursor-pointer",
          )}
        >
          <label>
            Replace<span className="sr-only"> photo</span>
            {picker}
          </label>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={done}
          aria-label={uploading ? "Cancel upload" : "Remove photo"}
          onClick={onClear}
        >
          {uploading ? "Cancel" : "Remove"}
        </Button>
      </div>

      <div className="flex min-h-11 items-center gap-2 text-sm">
        {state.phase === "failed" ? (
          <>
            <CircleAlertIcon
              aria-hidden="true"
              className="text-destructive size-4 shrink-0"
            />
            <p role="alert" className="text-destructive flex-1">
              {state.message}
            </p>
            {state.canRetry && (
              <Button variant="outline" size="sm" onClick={onRetry}>
                Try again
              </Button>
            )}
          </>
        ) : (
          <p
            aria-hidden="true"
            className="text-muted-foreground flex items-center gap-2 tabular-nums"
          >
            <DecorativeSpinner />
            {uploading ? `Uploading… ${state.percent}%` : "Opening your photo…"}
          </p>
        )}
      </div>
    </div>
  );
}
