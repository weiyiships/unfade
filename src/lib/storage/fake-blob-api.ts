import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { uploadPathnameSchema } from "@/lib/validation/upload";
import type { ImageStore } from "./image-store";

// A stand-in for Vercel Blob's upload API, for e2e runs only (#20). The e2e
// server points the browser's @vercel/blob client here with
// NEXT_PUBLIC_VERCEL_BLOB_API_URL, so the real uploader, token route, and
// POST /api/photos all run, and the bytes land in the server's fake store.
//
// Image bytes pass through a function only here, which CLAUDE.md decision 3
// otherwise forbids: the route answers 404 everywhere but a local or CI
// server with IMAGE_STORE=fake.

type Env = Record<string, string | undefined>;

/** True only for IMAGE_STORE=fake, outside production and Vercel. */
export function fakeBlobApiEnabled(env: Env): boolean {
  return (
    env.IMAGE_STORE === "fake" && env.NODE_ENV !== "production" && !env.VERCEL
  );
}

// What generateClientTokenFromReadWriteToken signs (upload-token.ts limits).
const payloadSchema = z.object({
  pathname: z.string(),
  allowedContentTypes: z.array(z.string()),
  maximumSizeInBytes: z.number().int().positive(),
  validUntil: z.number(),
});

type Payload = z.infer<typeof payloadSchema>;

function error(status: number, code: string, message: string): Response {
  return Response.json({ error: { code, message } }, { status });
}

/** The signed payload of a client token, or null if it isn't one we signed. */
function verifiedPayload(
  authorization: string | null,
  readWriteToken: string,
): Payload | null {
  const token = authorization?.match(/^Bearer (vercel_blob_client_.+)$/)?.[1];
  if (!token) return null;
  const encoded = token.split("_")[4] ?? "";
  const [signature = "", payload = ""] = Buffer.from(encoded, "base64")
    .toString()
    .split(".");
  const expected = createHmac("sha256", readWriteToken)
    .update(payload)
    .digest("hex");
  const given = Buffer.from(signature);
  if (
    given.length !== expected.length ||
    !timingSafeEqual(given, Buffer.from(expected))
  ) {
    return null;
  }
  try {
    const parsed = payloadSchema.safeParse(
      JSON.parse(Buffer.from(payload, "base64").toString()),
    );
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * Handles the single-part upload the Blob client sends:
 * `PUT <api>/?pathname=<pathname>` with the file as the body and the client
 * token as a bearer token. Checks what Blob checks (signature, expiry,
 * pathname, type, size), then stores the bytes at `pathname`.
 */
export async function handleFakeBlobPut(
  request: Request,
  { store, readWriteToken }: { store: ImageStore; readWriteToken: string },
): Promise<Response> {
  const payload = verifiedPayload(
    request.headers.get("authorization"),
    readWriteToken,
  );
  if (!payload) return error(403, "forbidden", "Invalid client token");
  if (payload.validUntil < Date.now()) {
    return error(403, "client_token_expired", "Client token has expired");
  }

  const pathname = new URL(request.url).searchParams.get("pathname") ?? "";
  if (pathname !== payload.pathname) {
    return error(403, "forbidden", "Pathname mismatch");
  }
  if (!uploadPathnameSchema.safeParse(pathname).success) {
    return error(400, "bad_request", "Invalid pathname");
  }
  const contentType = request.headers.get("x-content-type") ?? "";
  if (!payload.allowedContentTypes.includes(contentType)) {
    return error(400, "content_type_not_allowed", "Content type not allowed");
  }
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength > payload.maximumSizeInBytes) {
    return error(400, "file_too_large", "File is too large");
  }

  const url = await store.put(
    pathname,
    new Blob([bytes]).stream(),
    contentType,
  );
  const fileName = pathname.split("/").at(-1) ?? pathname;
  return Response.json({
    url,
    downloadUrl: `${url}?download=1`,
    pathname,
    contentType,
    contentDisposition: `attachment; filename="${fileName}"`,
    etag: `"${bytes.byteLength}"`,
  });
}
