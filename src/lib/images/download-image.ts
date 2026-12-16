import "server-only";
import { z } from "zod";
import { findOwnedRestoration, type Owner } from "@/lib/db/ownership";
import type { DbClient } from "@/lib/db/types";
import { DOWNLOAD_MESSAGES } from "@/lib/domain/upload-messages";
import { exportFileName } from "@/lib/domain/download-file-name";
import type { ImageStore } from "@/lib/storage/image-store";
import { downloadQuerySchema } from "@/lib/validation/download";
import { attachmentDisposition } from "./content-disposition";
import { convertImage } from "./convert-image";
import { imageNotFound } from "./serve-image";

const uuid = z.uuid();
// The image routes' 404, so a download can't probe ids either.
const notFound = imageNotFound;

function badRequest(code: string, message: string): Response {
  return Response.json(
    { error: { code, message } },
    { status: 400, headers: { "Cache-Control": "no-store" } },
  );
}

/**
 * The owner's restored photo as a PNG or JPEG file download, at its full
 * resolution (PRD FR-5, #14). Named as the owner chose, or after the original
 * with a "-restored" suffix; a JPEG uses the requested quality (#74).
 *
 * - The query is checked first. Its 400 doesn't depend on the id, so it
 *   reveals nothing about which restorations exist. A bad format is
 *   `invalid_format`; a bad name or quality is `invalid_export`.
 * - Everything the requester can't see is the image routes' 404: missing,
 *   someone else's, a malformed id, no session, no result yet, or a stored
 *   image that's gone.
 * - The stored URL never leaves the server.
 *
 * Rejects if the stored result can't be decoded; the route answers 500.
 */
export async function downloadRestoredImage(input: {
  db: DbClient;
  store: ImageStore;
  owner: Owner | null;
  restorationId: string;
  /** Raw query values; a repeated parameter is passed as a list. */
  query: { format: unknown; name?: unknown; quality?: unknown };
}): Promise<Response> {
  const query = downloadQuerySchema.safeParse(input.query);
  if (!query.success) {
    return query.error.issues.some((issue) => issue.path[0] === "format")
      ? badRequest("invalid_format", DOWNLOAD_MESSAGES.invalid_format)
      : badRequest("invalid_export", DOWNLOAD_MESSAGES.invalid_export);
  }
  const { format, name, quality } = query.data;

  if (!input.owner || !uuid.safeParse(input.restorationId).success) {
    return notFound();
  }
  const owned = await findOwnedRestoration(
    input.db,
    input.restorationId,
    input.owner,
  );
  const resultUrl = owned?.restoration.resultUrl;
  if (!owned || owned.restoration.status !== "succeeded" || !resultUrl) {
    return notFound();
  }
  const image = await input.store.read(resultUrl);
  if (!image) return notFound();

  const converted = await convertImage(image, format, { quality });
  return new Response(converted.body, {
    status: 200,
    headers: {
      "Content-Type": converted.contentType,
      "Content-Disposition": attachmentDisposition(
        exportFileName(name, owned.photo.fileName, format),
      ),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
