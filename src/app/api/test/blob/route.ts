import {
  fakeBlobApiEnabled,
  handleFakeBlobPut,
} from "@/lib/storage/fake-blob-api";
import { selectImageStore } from "@/lib/storage/select-image-store";

/**
 * e2e only (#20): the browser's Blob uploads land here when the e2e server
 * sets NEXT_PUBLIC_VERCEL_BLOB_API_URL. A plain 404 unless IMAGE_STORE=fake
 * outside production and Vercel (src/lib/storage/fake-blob-api.ts).
 */
export async function PUT(request: Request): Promise<Response> {
  if (!fakeBlobApiEnabled(process.env)) {
    return new Response(null, { status: 404 });
  }
  return handleFakeBlobPut(request, {
    store: selectImageStore(process.env),
    readWriteToken: process.env.BLOB_READ_WRITE_TOKEN ?? "",
  });
}
