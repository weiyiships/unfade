import "server-only";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db/client";
import { consumeRateLimit } from "@/lib/db/rate-limits";
import { restorationLimitMessage } from "@/lib/domain/rate-limits";
import { logError } from "@/lib/log";
import { restorationLimitKey } from "@/lib/rate-limit/keys";
import {
  configuredProviderName,
  selectProviderByName,
} from "@/lib/restoration/select-provider";
import { getRequestOwner } from "@/lib/session/request-owner";
import { selectImageStore } from "@/lib/storage/select-image-store";
import { NO_OPTIONS_MESSAGE } from "@/lib/validation/restoration-options";
import { startRestorationRequestSchema } from "@/lib/validation/start-restoration";
import { deleteRestoration } from "./delete-restoration";
import { pollRestoration } from "./poll-restoration";
import type { RestorationView } from "./restoration-view";
import { startRestoration } from "./start-restoration";

type RouteContext = { params: Promise<{ id: string }> };

const NO_STORE = { "Cache-Control": "no-store" };
const uuid = z.uuid();

function errorResponse(status: number, code: string, message: string) {
  return Response.json(
    { error: { code, message } },
    { status, headers: NO_STORE },
  );
}

const internalError = () =>
  errorResponse(500, "internal_error", "Something went wrong");

function restorationResponse(restoration: RestorationView, status: number) {
  return Response.json({ restoration }, { status, headers: NO_STORE });
}

async function readJson(request: NextRequest): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

/** `POST /api/restorations`: "Restore" (FR-2). */
export async function postRestoration(request: NextRequest): Promise<Response> {
  const parsed = startRestorationRequestSchema.safeParse(
    await readJson(request),
  );
  if (!parsed.success) {
    const noOptions = parsed.error.issues.some(
      (issue) => issue.message === NO_OPTIONS_MESSAGE,
    );
    return errorResponse(
      400,
      "invalid_request",
      noOptions ? NO_OPTIONS_MESSAGE : "Invalid restoration request",
    );
  }
  try {
    const owner = await getRequestOwner(request);
    if (!owner) return errorResponse(404, "not_found", "Photo not found");
    const providerName = configuredProviderName(process.env);
    const db = getDb();
    const result = await startRestoration({
      db,
      store: selectImageStore(process.env),
      provider: selectProviderByName(providerName, process.env),
      providerName,
      owner,
      photoId: parsed.data.photoId,
      options: parsed.data.options,
      checkLimit: () =>
        consumeRateLimit(
          db,
          "restorations",
          restorationLimitKey(owner, request.headers),
          new Date(),
        ),
    });
    if (!result.ok && result.code === "rate_limited") {
      return Response.json(
        {
          error: {
            code: "rate_limited",
            message: restorationLimitMessage(result.retryAfterSeconds),
          },
        },
        {
          status: 429,
          headers: {
            ...NO_STORE,
            "Retry-After": String(result.retryAfterSeconds),
          },
        },
      );
    }
    if (!result.ok) return errorResponse(404, "not_found", "Photo not found");
    return restorationResponse(result.restoration, 201);
  } catch (error) {
    logError("restorations.start", error);
    return internalError();
  }
}

/** `GET /api/restorations/:id`: the client polls this every 2 to 3 seconds. */
export async function getRestoration(
  request: NextRequest,
  context: RouteContext,
): Promise<Response> {
  const notFound = () =>
    errorResponse(404, "not_found", "Restoration not found");
  try {
    const { id } = await context.params;
    if (!uuid.safeParse(id).success) return notFound();
    const owner = await getRequestOwner(request);
    if (!owner) return notFound();
    const result = await pollRestoration({
      db: getDb(),
      store: selectImageStore(process.env),
      providerFor: (name) => selectProviderByName(name, process.env),
      owner,
      restorationId: id,
    });
    if (!result.ok) return notFound();
    return restorationResponse(result.restoration, 200);
  } catch (error) {
    logError("restorations.poll", error);
    return internalError();
  }
}

/** `DELETE /api/restorations/:id`: delete a restoration and its images (FR-6). */
export async function deleteRestorationRoute(
  request: NextRequest,
  context: RouteContext,
): Promise<Response> {
  const notFound = () =>
    errorResponse(404, "not_found", "Restoration not found");
  try {
    const { id } = await context.params;
    if (!uuid.safeParse(id).success) return notFound();
    const owner = await getRequestOwner(request);
    if (!owner) return notFound();
    const result = await deleteRestoration({
      db: getDb(),
      store: selectImageStore(process.env),
      owner,
      restorationId: id,
    });
    if (!result.ok) return notFound();
    return new Response(null, { status: 204, headers: NO_STORE });
  } catch (error) {
    logError("restorations.delete", error);
    return internalError();
  }
}
