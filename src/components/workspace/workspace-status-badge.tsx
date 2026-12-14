import { Badge } from "@/components/ui/badge";
import { DecorativeSpinner } from "@/components/ui/spinner";
import type { WorkspaceStatus } from "@/lib/domain/workspace-state";

const LABELS: Partial<Record<WorkspaceStatus, string>> = {
  processing: "Restoring",
  dirty: "Unapplied changes",
  failed: "Failed",
};

/**
 * A short state label for the toolbar (#71). Visual only, not a live region:
 * the panel's status line and alert announce the same states in full.
 */
export function WorkspaceStatusBadge({ status }: { status: WorkspaceStatus }) {
  const label = LABELS[status];
  if (!label) return null;
  return (
    <Badge
      variant={status === "failed" ? "destructive" : "secondary"}
      className="h-7 gap-1.5"
    >
      {status === "processing" && <DecorativeSpinner className="size-3" />}
      {label}
    </Badge>
  );
}
