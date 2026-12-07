import type { Owner } from "@/lib/db/ownership";
import { insertPhoto } from "@/lib/db/photos";
import type { DbClient } from "@/lib/db/types";
import { validateUpload } from "@/lib/domain/upload-validation";
import type { ImageStore } from "@/lib/storage/image-store";
import { finalizeUploadSchema } from "@/lib/validation/upload";

export type FinalizeResult =
  | { ok: true; photoId: string }
  | { ok: false; status: 400 | 404 | 409; code: string; message: string };

const INVALID: FinalizeResult = {
  ok: false,
  status: 400,
  code: "invalid_upload",
  message: "This upload can't be accepted. Please choose the photo again.",
};

/**
 * Turns a finished direct-to-Blob upload into a `photo` row (#8, CLAUDE.md
 * decision 3). The browser's own checks aren't trusted: the stored blob's
 * real type and size are checked again with the same upload rules. Errors
 * never name the stored URL, the pathname, or the file name.
 */
export async function finalizeUpload(input: {
  db: DbClient;
  store: ImageStore;
  owner: Owner;
  body: unknown;
}): Promise<FinalizeResult> {
  const parsed = finalizeUploadSchema.safeParse(input.body);
  if (!parsed.success) return INVALID;
  const { pathname, fileName, width, height } = parsed.data;

  const stored = await input.store.stat(pathname);
  if (!stored) {
    return {
      ok: false,
      status: 404,
      code: "not_found",
      message: "We couldn't find that upload. Please try again.",
    };
  }

  const check = validateUpload({
    contentType: stored.contentType,
    size: stored.size,
  });
  if (!check.ok) {
    return { ok: false, status: 400, code: check.code, message: check.message };
  }

  const inserted = await insertPhoto(input.db, input.owner, {
    originalUrl: stored.url,
    fileName,
    width,
    height,
  });
  if (!inserted.ok) {
    return {
      ok: false,
      status: 409,
      code: "already_finalized",
      message: "This photo was already added.",
    };
  }
  return { ok: true, photoId: inserted.photo.id };
}
