import "server-only";
import type { NextRequest } from "next/server";
import { getDb } from "@/lib/db/client";
import { logError } from "@/lib/log";
import { getRequestOwner } from "@/lib/session/request-owner";
import { selectImageStore } from "@/lib/storage/select-image-store";
import { downloadRestoredImage } from "./download-image";

type RouteContext = { params: Promise<{ id: string }> };

/**
 * `GET /api/restorations/:id/download?format=png|jpeg` (#14). Thin: read the
 * format and the owner, then hand off. A repeated `format` is passed as a
 * list, which the schema rejects. Faults return a generic 500 that names
 * nothing, logged as `downloads.restoration`.
 */
export async function getRestorationDownload(
  request: NextRequest,
  context: RouteContext,
): Promise<Response> {
  try {
    const { id } = await context.params;
    const formats = request.nextUrl.searchParams.getAll("format");
    return await downloadRestoredImage({
      db: getDb(),
      store: selectImageStore(process.env),
      owner: await getRequestOwner(request),
      restorationId: id,
      format: formats.length > 1 ? formats : formats[0],
    });
  } catch (error) {
    logError("downloads.restoration", error);
    return Response.json(
      { error: { code: "internal_error", message: "Something went wrong" } },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
