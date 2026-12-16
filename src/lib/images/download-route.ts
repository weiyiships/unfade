import "server-only";
import type { NextRequest } from "next/server";
import { DOWNLOAD_MESSAGES } from "@/lib/domain/upload-messages";
import { getDb } from "@/lib/db/client";
import { logError } from "@/lib/log";
import { getRequestOwner } from "@/lib/session/request-owner";
import { selectImageStore } from "@/lib/storage/select-image-store";
import { downloadRestoredImage } from "./download-image";

type RouteContext = { params: Promise<{ id: string }> };

/**
 * `GET /api/restorations/:id/download?format=png|jpeg[&name=…][&quality=60-100]`
 * (#14, #74). Thin: read the query and the owner, then hand off. A repeated
 * parameter is passed as a list, which the schema rejects. Faults return a generic 500 that names
 * nothing, logged as `downloads.restoration`.
 */
export async function getRestorationDownload(
  request: NextRequest,
  context: RouteContext,
): Promise<Response> {
  try {
    const { id } = await context.params;
    const params = request.nextUrl.searchParams;
    const param = (key: string) => {
      const values = params.getAll(key);
      return values.length > 1 ? values : values[0];
    };
    return await downloadRestoredImage({
      db: getDb(),
      store: selectImageStore(process.env),
      owner: await getRequestOwner(request),
      restorationId: id,
      query: {
        format: param("format"),
        name: param("name"),
        quality: param("quality"),
      },
    });
  } catch (error) {
    logError("downloads.restoration", error);
    return Response.json(
      {
        error: { code: "internal_error", message: DOWNLOAD_MESSAGES.failed },
      },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
