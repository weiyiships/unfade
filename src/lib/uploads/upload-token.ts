import {
  ALLOWED_UPLOAD_TYPES,
  MAX_UPLOAD_BYTES,
} from "@/lib/domain/upload-validation";
import { UPLOAD_MESSAGES } from "@/lib/domain/upload-messages";
import { uploadPathnameSchema } from "@/lib/validation/upload";

/** Limits written into a Blob client-upload token; Blob refuses anything else. */
export type TokenOptions = {
  allowedContentTypes: string[];
  maximumSizeInBytes: number;
  addRandomSuffix: false;
};

export type TokenDecision =
  | { ok: true; options: TokenOptions }
  | { ok: false; code: "invalid_pathname"; message: string };

/**
 * What the upload token route lets the browser upload to `pathname`
 * (CLAUDE.md decision 3). Type and size come from the same rules the
 * browser checks, so the two sides can't drift. No random suffix: the
 * pathname is already an unguessable UUID, and finalize looks it up.
 */
export function tokenOptionsFor(pathname: string): TokenDecision {
  if (!uploadPathnameSchema.safeParse(pathname).success) {
    return {
      ok: false,
      code: "invalid_pathname",
      message: UPLOAD_MESSAGES.invalid_upload,
    };
  }
  return {
    ok: true,
    options: {
      allowedContentTypes: [...ALLOWED_UPLOAD_TYPES],
      maximumSizeInBytes: MAX_UPLOAD_BYTES,
      addRandomSuffix: false,
    },
  };
}
