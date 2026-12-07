import type {
  RestorationStep,
  StepKind,
} from "@/lib/domain/restoration-options";

export type ReplicateModel = {
  version: string;
  buildInput(imageUrl: string, step: RestorationStep): Record<string, unknown>;
};

// Stub: implemented in the next commit (#10).
export const REPLICATE_MODELS = {} as Record<StepKind, ReplicateModel>;
