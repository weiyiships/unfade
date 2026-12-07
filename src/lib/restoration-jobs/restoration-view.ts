import type { Restoration } from "@/lib/db/types";
import type { RestorationStatus } from "@/lib/domain/restoration-status";

/** What the client sees of a restoration: never a stored or provider URL. */
export type RestorationView = {
  id: string;
  status: RestorationStatus;
  error: string | null;
  resultImageUrl: string | null;
};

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
