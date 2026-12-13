import type { Restoration } from "@/lib/db/types";
import { deriveStepProgress } from "@/lib/domain/processing-steps";
import { orderOptions } from "@/lib/domain/restoration-options";
import { describeProviderProgress } from "@/lib/restoration/describe-progress";
import type { RestorationView } from "@/lib/validation/restoration-view";

export type { RestorationView };

export type JobResult =
  { ok: true; restoration: RestorationView } | { ok: false; code: "not_found" };

export type StartResult =
  JobResult | { ok: false; code: "rate_limited"; retryAfterSeconds: number };

export function toView(row: Restoration): RestorationView {
  return {
    id: row.id,
    status: row.status,
    error: row.status === "failed" ? row.error : null,
    resultImageUrl:
      row.status === "succeeded" && row.resultUrl
        ? `/api/restorations/${row.id}/image`
        : null,
    // Derived from the stored options and job id; the id itself never leaves.
    steps: deriveStepProgress(
      orderOptions(row.optionsJson),
      row.status,
      describeProviderProgress(row.provider, row.providerJobId)
        ?.remainingSteps ?? null,
    ),
  };
}
