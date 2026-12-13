import "server-only";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db/client";
import { listOwnedPhotoResults } from "@/lib/db/photo-results";
import { logError } from "@/lib/log";
import { getRequestOwner } from "@/lib/session/request-owner";
import type { PhotoRestoration } from "@/lib/validation/photo-restorations";

type RouteContext = { params: Promise<{ id: string }> };

const NO_STORE = { "Cache-Control": "no-store" };
const uuid = z.uuid();

function errorResponse(status: number, code: string, message: string) {
  return Response.json(
    { error: { code, message } },
    { status, headers: NO_STORE },
  );
}

/**
 * `GET /api/photos/:id/restorations`: the photo's succeeded results, oldest
 * first, for the workspace history (#75). Every miss is the same 404.
 */
export async function getPhotoRestorations(
  request: NextRequest,
  context: RouteContext,
): Promise<Response> {
  const notFound = () => errorResponse(404, "not_found", "Photo not found");
  try {
    const { id } = await context.params;
    if (!uuid.safeParse(id).success) return notFound();
    const owner = await getRequestOwner(request);
    if (!owner) return notFound();
    const results = await listOwnedPhotoResults(getDb(), id, owner);
    if (!results) return notFound();
    const body: { restorations: PhotoRestoration[] } = {
      restorations: results.map((result) => ({
        id: result.id,
        options: result.options,
        createdAt: result.createdAt.toISOString(),
        resultImageUrl: `/api/restorations/${result.id}/image`,
      })),
    };
    return Response.json(body, { headers: NO_STORE });
  } catch (error) {
    logError("photos.restorations", error);
    return errorResponse(500, "internal_error", "Something went wrong");
  }
}
