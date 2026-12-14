import { z } from "zod";
import type { AllowedUploadType } from "@/lib/domain/upload-validation";

const EXTENSIONS: Record<AllowedUploadType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/**
 * Where a browser upload lands in Blob: `originals/<random uuid>.<ext>`.
 * The random UUID is the only thing that ties a blob to the browser that
 * uploaded it, so nothing else (no file name, no folders) is allowed.
 */
export const uploadPathnameSchema = z
  .string()
  .regex(
    /^originals\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/,
  );

/** A fresh, unguessable upload pathname for a file of `type`. */
export function newUploadPathname(type: AllowedUploadType): string {
  return `originals/${crypto.randomUUID()}.${EXTENSIONS[type]}`;
}

/** Body of `POST /api/photos`, sent after the browser's upload finishes. */
export const finalizeUploadSchema = z
  .object({
    pathname: uploadPathnameSchema,
    fileName: z.string().trim().min(1).max(255),
    width: z.number().int().positive().max(20_000),
    height: z.number().int().positive().max(20_000),
  })
  .strict();

export type FinalizeUploadInput = z.infer<typeof finalizeUploadSchema>;
