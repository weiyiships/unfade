import "server-only";
import { z } from "zod";
import type {
  ProviderStatus,
  RestorationJob,
  RestorationProvider,
} from "./types";

const MISSING_TOKEN =
  "REPLICATE_API_TOKEN is not set. Run `vercel env pull` or copy .env.example to .env.local.";

const replicateEnvSchema = z.object({
  REPLICATE_API_TOKEN: z
    .string({ error: MISSING_TOKEN })
    .min(1, { error: MISSING_TOKEN }),
});

export function parseReplicateEnv(env: Record<string, string | undefined>): {
  apiToken: string;
} {
  const parsed = replicateEnvSchema.safeParse(env);
  if (!parsed.success) throw new Error(parsed.error.issues[0].message);
  return { apiToken: parsed.data.REPLICATE_API_TOKEN };
}

const outputUrl = z.url({ protocol: /^https$/ });

/** The fields we use from a Replicate prediction (GET/POST /v1/predictions). */
export const predictionSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["starting", "processing", "succeeded", "failed", "canceled"]),
  output: z.union([outputUrl, z.array(outputUrl), z.null()]).default(null),
  error: z.unknown().optional(),
});

export type Prediction = z.infer<typeof predictionSchema>;

// Stub: implemented in the next commit (#10).
export class ReplicateProvider implements RestorationProvider {
  constructor(_options: { apiToken: string; fetch?: typeof fetch }) {}

  async start(_job: RestorationJob): Promise<string> {
    throw new Error("not implemented");
  }

  async getStatus(_providerJobId: string): Promise<ProviderStatus> {
    throw new Error("not implemented");
  }
}
