import "server-only";
import { handleUpload } from "@vercel/blob/client";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { UPLOAD_MESSAGES } from "@/lib/domain/upload-messages";
import { getDb } from "@/lib/db/client";
import { logError } from "@/lib/log";
import {
  ensureVisitorSession,
  getRequestOwner,
} from "@/lib/session/request-owner";
import { selectImageStore } from "@/lib/storage/select-image-store";
import { finalizeUpload } from "./finalize-upload";
import { tokenOptionsFor } from "./upload-token";

const NO_STORE = { "Cache-Control": "no-store" };

function errorResponse(status: number, code: string, message: string) {
  return NextResponse.json(
    { error: { code, message } },
    { status, headers: NO_STORE },
  );
}

const internalError = (message: string) =>
  errorResponse(500, "internal_error", message);

const invalidUpload = () =>
  errorResponse(400, "invalid_upload", UPLOAD_MESSAGES.invalid_upload);

async function readJson(request: NextRequest): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

// Only the token request is accepted. Upload-completed webhooks are refused:
// the photo row is created by POST /api/photos instead (CLAUDE.md decision 3).
const tokenEventSchema = z.object({
  type: z.literal("blob.generate-client-token"),
  payload: z.object({
    pathname: z.string(),
    clientPayload: z.string().nullable(),
    multipart: z.boolean(),
  }),
});

/**
 * `POST /api/uploads`: issues a Blob client-upload token (#8). The browser
 * then uploads the photo straight to Blob, so image bytes never pass through
 * this function. Starts (or refreshes) the visitor session.
 */
export async function postUploadToken(request: NextRequest): Promise<Response> {
  const event = tokenEventSchema.safeParse(await readJson(request));
  if (!event.success) return invalidUpload();
  const decision = tokenOptionsFor(event.data.payload.pathname);
  if (!decision.ok) {
    return errorResponse(400, decision.code, decision.message);
  }
  try {
    const { cookie } = await ensureVisitorSession(request);
    const result = await handleUpload({
      body: event.data,
      request,
      onBeforeGenerateToken: async () => decision.options,
    });
    const response = NextResponse.json(result, { headers: NO_STORE });
    response.cookies.set(cookie.name, cookie.value, cookie.options);
    return response;
  } catch (error) {
    logError("uploads.token", error);
    return internalError(UPLOAD_MESSAGES.token_failed);
  }
}

/** `POST /api/photos`: turns a finished direct upload into a photo (#8). */
export async function postPhoto(request: NextRequest): Promise<Response> {
  const body = await readJson(request);
  try {
    const owner = await getRequestOwner(request);
    if (!owner) {
      return errorResponse(404, "not_found", UPLOAD_MESSAGES.not_found);
    }
    const result = await finalizeUpload({
      db: getDb(),
      store: selectImageStore(process.env),
      owner,
      body,
    });
    if (!result.ok) {
      return errorResponse(result.status, result.code, result.message);
    }
    return NextResponse.json(
      { photo: { id: result.photoId } },
      { status: 201, headers: NO_STORE },
    );
  } catch (error) {
    logError("uploads.photo", error);
    return internalError(UPLOAD_MESSAGES.save_failed);
  }
}
