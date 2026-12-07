import type { Restoration } from "@/lib/db/types";
import type { RestorationView } from "@/lib/validation/restoration-view";

export type { RestorationView };

export type JobResult =
  { ok: true; restoration: RestorationView } | { ok: false; code: "not_found" };

export function toView(row: Restoration): RestorationView {
  return {
    id: row.id,
    status: row.status,
    error: row.status === "failed" ? row.error : null,
    resultImageUrl:
      row.status === "succeeded" && row.resultUrl
        ? `/api/restorations/${row.id}/image`
        : null,
  };
}
