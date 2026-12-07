import type { Owner } from "@/lib/db/ownership";
import { insertPhoto } from "@/lib/db/photos";
import type { DbClient } from "@/lib/db/types";
import {
  detectImageType,
  IMAGE_SIGNATURE_BYTES,
  validateUpload,
} from "@/lib/domain/upload-validation";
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

const NOT_FOUND: FinalizeResult = {
  ok: false,
  status: 404,
  code: "not_found",
  message: "We couldn't find that upload. Please try again.",
};

const NOT_AN_IMAGE: FinalizeResult = {
  ok: false,
  status: 400,
  code: "unsupported_type",
  message: "Please upload a JPEG, PNG, or WebP photo.",
};

/** Up to the first `n` bytes of a stream, then stops reading it. */
async function readHead(
  body: ReadableStream<Uint8Array>,
  n: number,
): Promise<Uint8Array> {
  const reader = body.getReader();
  const head = new Uint8Array(n);
  let filled = 0;
  try {
    while (filled < n) {
      const { done, value } = await reader.read();
      if (done) break;
      const take = Math.min(value.length, n - filled);
      head.set(value.subarray(0, take), filled);
      filled += take;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return head.subarray(0, filled);
}

/**
 * Turns a finished direct-to-Blob upload into a `photo` row (#8, CLAUDE.md
 * decision 3). The browser's own checks aren't trusted. The stored size and
 * declared type are checked again with the same upload rules, and since Blob
 * keeps whatever type the uploader declared, the file's first bytes must
 * also be that type. Errors never name the stored URL, the pathname, or the
 * file name.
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
  if (!stored) return NOT_FOUND;

  const check = validateUpload({
    contentType: stored.contentType,
    size: stored.size,
  });
  if (!check.ok) {
    return { ok: false, status: 400, code: check.code, message: check.message };
  }

  const image = await input.store.read(stored.url);
  if (!image) return NOT_FOUND;
  const head = await readHead(image.body, IMAGE_SIGNATURE_BYTES);
  if (detectImageType(head) !== stored.contentType) return NOT_AN_IMAGE;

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
