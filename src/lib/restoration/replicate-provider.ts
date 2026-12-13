import "server-only";
import { z } from "zod";
import type { RestorationStep } from "@/lib/domain/restoration-options";
import { ProviderError } from "./provider-error";
import { REPLICATE_MODELS } from "./replicate-models";
import {
  outputContentType,
  type ProviderOutput,
  type ProviderProgress,
  type ProviderStatus,
  type RestorationJob,
  type RestorationProvider,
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

// Output files live on replicate.delivery or a subdomain. Anything else is
// rejected, so a bad response can't make us fetch (or send a token to) another host.
const outputUrl = z.url({
  protocol: /^https$/,
  hostname: /^(.+\.)?replicate\.delivery$/,
});

/** The fields we use from a Replicate prediction (GET/POST /v1/predictions). */
export const predictionSchema = z.object({
  // Alphanumeric, so it can sit inside our provider job id.
  id: z.string().regex(/^[A-Za-z0-9]+$/),
  status: z.enum(["starting", "processing", "succeeded", "failed", "canceled"]),
  output: z.union([outputUrl, z.array(outputUrl), z.null()]).default(null),
  error: z.unknown().optional(),
});

export type Prediction = z.infer<typeof predictionSchema>;

const API_URL = "https://api.replicate.com/v1/predictions";
const REQUEST_TIMEOUT_MS = 10_000;
// Downloads include the body; an upscaled image can take a while.
const DOWNLOAD_TIMEOUT_MS = 45_000;
const GENERIC_FAILURE = "Restoration failed. Please try again.";
const UNEXPECTED_RESPONSE =
  "The restoration service sent an unexpected response.";

// Provider job id: `replicate:<predictionId>:<steps still to run>`, e.g.
// `replicate:abc123:faces,upscale-4`. Stateless, so any request can poll it.
const JOB_ID_PATTERN = /^replicate:([A-Za-z0-9]+):(.*)$/;

function encodeStep(step: RestorationStep): string {
  return step.kind === "upscale" ? `upscale-${step.factor}` : step.kind;
}

function decodeStep(token: string): RestorationStep | null {
  switch (token) {
    case "restore":
    case "faces":
    case "colorize":
      return { kind: token };
    case "upscale-2":
      return { kind: "upscale", factor: 2 };
    case "upscale-4":
      return { kind: "upscale", factor: 4 };
    default:
      return null;
  }
}

function encodeJobId(predictionId: string, remaining: RestorationStep[]) {
  return `replicate:${predictionId}:${remaining.map(encodeStep).join(",")}`;
}

function decodeJobId(
  providerJobId: string,
): { predictionId: string; remaining: RestorationStep[] } | null {
  const match = JOB_ID_PATTERN.exec(providerJobId);
  if (!match) return null;
  const [, predictionId, steps] = match;
  const remaining: RestorationStep[] = [];
  for (const token of steps === "" ? [] : steps.split(",")) {
    const step = decodeStep(token);
    if (!step) return null;
    remaining.push(step);
  }
  return { predictionId, remaining };
}

/**
 * How far a chained job is, read from its stored id alone (#73): the number
 * of steps still to start after the running prediction. Null for an id this
 * adapter can't read. The prediction id itself never leaves this module.
 */
export function describeReplicateProgress(
  providerJobId: string,
): ProviderProgress | null {
  const job = decodeJobId(providerJobId);
  return job ? { remainingSteps: job.remaining.length } : null;
}

function isRetryable(httpStatus: number): boolean {
  return httpStatus === 429 || httpStatus >= 500;
}

/** The output image URL; a model may return several files, the last is the result. */
function outputUrlOf(prediction: Prediction): string | null {
  const { output } = prediction;
  if (typeof output === "string") return output;
  return output?.at(-1) ?? null;
}

export class ReplicateProvider implements RestorationProvider {
  private readonly apiToken: string;
  private readonly fetch: typeof fetch;

  constructor(options: { apiToken: string; fetch?: typeof fetch }) {
    this.apiToken = options.apiToken;
    this.fetch = options.fetch ?? ((input, init) => fetch(input, init));
  }

  async start(job: RestorationJob): Promise<string> {
    const [first, ...rest] = job.steps;
    if (!first) {
      throw new ProviderError("A restoration needs at least one step.", {
        retryable: false,
      });
    }
    const prediction = await this.createPrediction(first, job.imageUrl);
    return encodeJobId(prediction.id, rest);
  }

  async getStatus(providerJobId: string): Promise<ProviderStatus> {
    const job = decodeJobId(providerJobId);
    if (!job) return { status: "failed", error: "Unknown job" };

    const response = await this.request(`/${job.predictionId}`, {
      method: "GET",
    });
    if (response.status === 404) {
      return { status: "failed", error: GENERIC_FAILURE };
    }
    if (!response.ok) {
      throw new ProviderError(
        `Replicate status check failed with HTTP ${response.status}.`,
        { retryable: isRetryable(response.status) },
      );
    }
    const parsed = predictionSchema.safeParse(await readJson(response));
    if (!parsed.success)
      return { status: "failed", error: UNEXPECTED_RESPONSE };

    const prediction = parsed.data;
    switch (prediction.status) {
      case "starting":
      case "processing":
        return { status: "processing" };
      case "failed":
      case "canceled":
        return { status: "failed", error: GENERIC_FAILURE };
      case "succeeded": {
        const outputUrl = outputUrlOf(prediction);
        if (!outputUrl) return { status: "failed", error: UNEXPECTED_RESPONSE };
        const [next, ...rest] = job.remaining;
        if (!next) return { status: "succeeded", outputUrl };
        // Chain: this step's output is the next step's input. This POST costs
        // money and Replicate has no idempotency key, so the caller must hold a
        // per-job lease while calling getStatus (CLAUDE.md decision 2).
        const started = await this.createPrediction(next, outputUrl);
        return {
          status: "processing",
          providerJobId: encodeJobId(started.id, rest),
        };
      }
    }
  }

  private async createPrediction(
    step: RestorationStep,
    imageUrl: string,
  ): Promise<Prediction> {
    const model = REPLICATE_MODELS[step.kind];
    const response = await this.request("", {
      method: "POST",
      body: JSON.stringify({
        version: model.version,
        input: model.buildInput(imageUrl, step),
      }),
    });
    if (!response.ok) {
      throw new ProviderError(
        `Replicate rejected the ${step.kind} step with HTTP ${response.status}.`,
        { retryable: isRetryable(response.status) },
      );
    }
    const parsed = predictionSchema.safeParse(await readJson(response));
    if (!parsed.success) {
      throw new ProviderError(UNEXPECTED_RESPONSE, { retryable: false });
    }
    return parsed.data;
  }

  async fetchOutput(url: string): Promise<ProviderOutput> {
    // Same host rule as the prediction schema: never send the token elsewhere.
    if (!outputUrl.safeParse(url).success) {
      throw new ProviderError(UNEXPECTED_RESPONSE, { retryable: false });
    }
    let response: Response;
    try {
      response = await this.fetch(url, {
        method: "GET",
        signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
        headers: { Authorization: `Bearer ${this.apiToken}` },
      });
    } catch {
      throw new ProviderError("Could not reach the restoration service.", {
        retryable: true,
      });
    }
    if (!response.ok) {
      throw new ProviderError(
        `Replicate output download failed with HTTP ${response.status}.`,
        { retryable: isRetryable(response.status) },
      );
    }
    const contentType = outputContentType(response.headers.get("content-type"));
    if (!contentType || !response.body) {
      throw new ProviderError(UNEXPECTED_RESPONSE, { retryable: false });
    }
    return { body: response.body, contentType };
  }

  private async request(path: string, init: RequestInit): Promise<Response> {
    try {
      return await this.fetch(`${API_URL}${path}`, {
        ...init,
        // A hung connection must not hold the poll open (decision 4); the
        // abort lands in the catch below as a retryable error.
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        headers: {
          Authorization: `Bearer ${this.apiToken}`,
          "Content-Type": "application/json",
        },
      });
    } catch {
      throw new ProviderError("Could not reach the restoration service.", {
        retryable: true,
      });
    }
  }
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}
