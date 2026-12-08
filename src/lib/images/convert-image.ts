import "server-only";
import sharp from "sharp";
import type { StoredImage } from "@/lib/storage/image-store";
import type { DownloadFormat } from "@/lib/validation/download";

const MIME = { png: "image/png", jpeg: "image/jpeg" } as const;

export type ConvertedImage = {
  body: ReadableStream<Uint8Array>;
  contentType: (typeof MIME)[DownloadFormat];
};

/**
 * The stored restored image in the requested download format, at its full
 * resolution (PRD FR-5, #14).
 *
 * - Already in that format: the stored bytes are sent unchanged, so there's
 *   no re-encode and no quality loss.
 * - Otherwise: decoded and re-encoded with sharp, with no resize. JPEG has no
 *   transparency, so transparent areas go on white. The ICC color profile is
 *   kept so colors don't shift.
 *
 * Rejects if the bytes can't be decoded.
 */
export async function convertImage(
  image: StoredImage,
  format: DownloadFormat,
): Promise<ConvertedImage> {
  const contentType = MIME[format];
  if (image.contentType === contentType) {
    return { body: image.body, contentType };
  }

  const input = Buffer.from(await new Response(image.body).arrayBuffer());
  const pipeline = sharp(input).keepIccProfile();
  const encoded =
    format === "jpeg"
      ? pipeline
          .flatten({ background: "#ffffff" })
          .jpeg({ quality: 95, chromaSubsampling: "4:4:4" })
      : pipeline.png();
  const output = await encoded.toBuffer();
  return { body: new Blob([new Uint8Array(output)]).stream(), contentType };
}
