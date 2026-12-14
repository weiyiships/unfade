import "server-only";
import type { NextRequest } from "next/server";
import { getDb } from "@/lib/db/client";
import { logError } from "@/lib/log";
import { getRequestOwner } from "@/lib/session/request-owner";
import { selectImageStore } from "@/lib/storage/select-image-store";
import { type ImageTarget, serveImage } from "./serve-image";

type RouteContext = { params: Promise<{ id: string }> };

/**
 * GET handler for an owner-checked image route. Thin: resolve the owner, then
 * hand off to serveImage. Faults return a generic 500 that names nothing
 * (no stored URL, no file name), and are logged by error name and code only.
 */
export function imageRouteHandler(kind: ImageTarget["kind"]) {
  return async function GET(
    request: NextRequest,
    context: RouteContext,
  ): Promise<Response> {
    try {
      const { id } = await context.params;
      return await serveImage({
        db: getDb(),
        store: selectImageStore(process.env),
        owner: await getRequestOwner(request),
        target: { kind, id },
      });
    } catch (error) {
      logError(`images.${kind}`, error);
      return Response.json(
        { error: { code: "internal_error", message: "Something went wrong" } },
        { status: 500, headers: { "Cache-Control": "no-store" } },
      );
    }
  };
}
