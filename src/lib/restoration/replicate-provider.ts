import "server-only";
import { z } from "zod";

// Stub: implemented in the next commit (#10).
export function parseReplicateEnv(_env: Record<string, string | undefined>): {
  apiToken: string;
} {
  throw new Error("not implemented");
}

export const predictionSchema = z.never();
