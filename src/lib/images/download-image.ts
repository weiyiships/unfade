import "server-only";
import { z } from "zod";
import { findOwnedRestoration, type Owner } from "@/lib/db/ownership";
import type { DbClient } from "@/lib/db/types";
import { restoredFileName } from "@/lib/domain/download-file-name";
import type { ImageStore } from "@/lib/storage/image-store";
import { downloadQuerySchema } from "@/lib/validation/download";
import { attachmentDisposition } from "./content-disposition";
import { convertImage } from "./convert-image";

const uuid = z.uuid();

/** Same body and headers as the image routes' 404, so ids can't be probed. */
function notFound(): Response {
  return Response.json(
    { error: { code: "not_found", message: "Image not found" } },
    { status: 404, headers: { "Cache-Control": "no-store" } },
  );
}

function invalidFormat(): Response {
  return Response.json(
    { error: { code: "invalid_format", message: "Choose PNG or JPEG." } },
    { status: 400, headers: { "Cache-Control": "no-store" } },
  );
}

/**
 * The owner's restored photo as a PNG or JPEG file download, at its full
 * resolution, named after the original with a "-restored" suffix (PRD FR-5,
 * #14).
 *
 * - The format is checked first. Its 400 doesn't depend on the id, so it
 *   reveals nothing about which restorations exist.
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
  format: unknown;
}): Promise<Response> {
  const query = downloadQuerySchema.safeParse({ format: input.format });
  if (!query.success) return invalidFormat();
  const { format } = query.data;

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

  const converted = await convertImage(image, format);
  return new Response(converted.body, {
    status: 200,
    headers: {
      "Content-Type": converted.contentType,
      "Content-Disposition": attachmentDisposition(
        restoredFileName(owned.photo.fileName, format),
      ),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
