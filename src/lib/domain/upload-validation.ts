import { UPLOAD_MESSAGES } from "./upload-messages";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/** Shared with the Blob client-upload token route so both sides enforce the same list. */
export const ALLOWED_UPLOAD_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;
export type AllowedUploadType = (typeof ALLOWED_UPLOAD_TYPES)[number];

function isAllowedType(type: string): type is AllowedUploadType {
  return (ALLOWED_UPLOAD_TYPES as readonly string[]).includes(type);
}

/** How many leading bytes `detectImageType` needs. */
export const IMAGE_SIGNATURE_BYTES = 12;

const JPEG = [0xff, 0xd8, 0xff];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const RIFF = [0x52, 0x49, 0x46, 0x46]; // "RIFF"
const WEBP = [0x57, 0x45, 0x42, 0x50]; // "WEBP", at offset 8

function startsWith(head: Uint8Array, signature: number[], offset = 0) {
  return signature.every((byte, i) => head[offset + i] === byte);
}

/**
 * The upload type a file's first bytes actually are, or null if they're
 * none of JPEG, PNG, or WebP. A declared content type is only a label the
 * uploader chose; this checks the file itself.
 */
export function detectImageType(head: Uint8Array): AllowedUploadType | null {
  if (startsWith(head, JPEG)) return "image/jpeg";
  if (startsWith(head, PNG)) return "image/png";
  if (startsWith(head, RIFF) && startsWith(head, WEBP, 8)) return "image/webp";
  return null;
}

export type UploadCheck =
  | { ok: true }
  | {
      ok: false;
      code: "unsupported_type" | "file_too_large" | "empty_file";
      message: string;
    };

export function validateUpload(file: {
  contentType: string;
  size: number;
}): UploadCheck {
  if (!isAllowedType(file.contentType)) {
    return {
      ok: false,
      code: "unsupported_type",
      message: UPLOAD_MESSAGES.unsupported_type,
    };
  }
  if (file.size <= 0) {
    return {
      ok: false,
      code: "empty_file",
      message: UPLOAD_MESSAGES.empty_file,
    };
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return {
      ok: false,
      code: "file_too_large",
      message: UPLOAD_MESSAGES.file_too_large,
    };
  }
  return { ok: true };
}
