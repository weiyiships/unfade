import "server-only";
import { z } from "zod";
import { ProviderError } from "./provider-error";
import {
  outputContentType,
  type ProviderOutput,
  type ProviderStatus,
  type RestorationJob,
  type RestorationProvider,
} from "./types";

/**
 * Our own restorer (`local-restorer/server.py`): open-source models behind a
 * small job API, on a Docker host such as a Hugging Face Space. One job runs every
 * step, so there is no chaining here.
 */

const MISSING_URL =
  "SELFHOSTED_RESTORER_URL is not set. Set it to the restorer's base URL, e.g. https://<you>-<space>.hf.space.";
const MISSING_TOKEN =
  "SELFHOSTED_RESTORER_TOKEN is not set. Use the RESTORER_TOKEN secret of the restorer.";

// https anywhere; plain http only for a restorer on this machine.
const baseUrlSchema = z
  .url({ error: MISSING_URL })
  .refine(
    (value) => {
      const url = new URL(value);
      if (url.protocol === "https:") return true;
      return (
        url.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
      );
    },
    { error: "SELFHOSTED_RESTORER_URL must use https (or http on localhost)." },
  )
  .transform((value) => value.replace(/\/+$/, ""));

const envSchema = z.object({
  SELFHOSTED_RESTORER_URL: baseUrlSchema,
  SELFHOSTED_RESTORER_TOKEN: z
    .string({ error: MISSING_TOKEN })
    .min(1, { error: MISSING_TOKEN }),
});

export type SelfhostedOptions = {
  baseUrl: string;
  token: string;
  fetch?: typeof fetch;
};

export function parseSelfhostedEnv(env: Record<string, string | undefined>): {
  baseUrl: string;
  token: string;
} {
  const parsed = envSchema.safeParse({
    SELFHOSTED_RESTORER_URL: env.SELFHOSTED_RESTORER_URL || undefined,
    SELFHOSTED_RESTORER_TOKEN: env.SELFHOSTED_RESTORER_TOKEN,
  });
  if (!parsed.success) throw new Error(parsed.error.issues[0].message);
  return {
    baseUrl: parsed.data.SELFHOSTED_RESTORER_URL,
    token: parsed.data.SELFHOSTED_RESTORER_TOKEN,
  };
}

// The restorer's job ids are uuid4 hex.
const JOB_ID = /^[0-9a-f]{32}$/;
const JOB_ID_PREFIX = "selfhosted:";

export const jobSchema = z.object({
  id: z.string().regex(JOB_ID),
  status: z.enum(["queued", "processing", "succeeded", "failed"]),
});

const REQUEST_TIMEOUT_MS = 10_000;
const DOWNLOAD_TIMEOUT_MS = 45_000;
const GENERIC_FAILURE = "Restoration failed. Please try again.";
const UNEXPECTED_RESPONSE =
  "The restoration service sent an unexpected response.";

function isRetryable(httpStatus: number): boolean {
  return httpStatus === 429 || httpStatus >= 500;
}

export class SelfhostedProvider implements RestorationProvider {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly fetch: typeof fetch;

  constructor(options: SelfhostedOptions) {
    this.baseUrl = options.baseUrl;
    this.token = options.token;
    this.fetch = options.fetch ?? ((input, init) => fetch(input, init));
  }

  async start(job: RestorationJob): Promise<string> {
    if (job.steps.length === 0) {
      throw new ProviderError("A restoration needs at least one step.", {
        retryable: false,
      });
    }
    const response = await this.request("/jobs", {
      method: "POST",
      body: JSON.stringify({ imageUrl: job.imageUrl, steps: job.steps }),
    });
    if (!response.ok) {
      throw new ProviderError(
        `The restorer rejected the job with HTTP ${response.status}.`,
        { retryable: isRetryable(response.status) },
      );
    }
    const parsed = jobSchema.safeParse(await readJson(response));
    if (!parsed.success) {
      throw new ProviderError(UNEXPECTED_RESPONSE, { retryable: false });
    }
    return `${JOB_ID_PREFIX}${parsed.data.id}`;
  }

  async getStatus(providerJobId: string): Promise<ProviderStatus> {
    const id = providerJobId.startsWith(JOB_ID_PREFIX)
      ? providerJobId.slice(JOB_ID_PREFIX.length)
      : "";
    if (!JOB_ID.test(id)) return { status: "failed", error: "Unknown job" };

    const response = await this.request(`/jobs/${id}`, { method: "GET" });
    // The restorer forgets jobs when it restarts.
    if (response.status === 404) {
      return { status: "failed", error: GENERIC_FAILURE };
    }
    if (!response.ok) {
      throw new ProviderError(
        `The restorer status check failed with HTTP ${response.status}.`,
        { retryable: isRetryable(response.status) },
      );
    }
    const parsed = jobSchema.safeParse(await readJson(response));
    if (!parsed.success || parsed.data.id !== id) {
      return { status: "failed", error: UNEXPECTED_RESPONSE };
    }
    switch (parsed.data.status) {
      case "queued":
      case "processing":
        return { status: "processing" };
      case "failed":
        return { status: "failed", error: GENERIC_FAILURE };
      case "succeeded":
        return { status: "succeeded", outputUrl: this.outputUrl(id) };
    }
  }

  async fetchOutput(url: string): Promise<ProviderOutput> {
    // Only our own restorer's output URLs: never send the token elsewhere.
    const match = /^\/jobs\/([0-9a-f]{32})\/output$/.exec(
      url.startsWith(this.baseUrl) ? url.slice(this.baseUrl.length) : "",
    );
    if (!match) {
      throw new ProviderError(UNEXPECTED_RESPONSE, { retryable: false });
    }
    const response = await this.request(
      `/jobs/${match[1]}/output`,
      { method: "GET" },
      DOWNLOAD_TIMEOUT_MS,
    );
    if (!response.ok) {
      throw new ProviderError(
        `The restorer output download failed with HTTP ${response.status}.`,
        { retryable: isRetryable(response.status) },
      );
    }
    const contentType = outputContentType(response.headers.get("content-type"));
    if (!contentType || !response.body) {
      throw new ProviderError(UNEXPECTED_RESPONSE, { retryable: false });
    }
    return { body: response.body, contentType };
  }

  private outputUrl(id: string): string {
    return `${this.baseUrl}/jobs/${id}/output`;
  }

  private async request(
    path: string,
    init: RequestInit,
    timeoutMs = REQUEST_TIMEOUT_MS,
  ): Promise<Response> {
    try {
      return await this.fetch(`${this.baseUrl}${path}`, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          Authorization: `Bearer ${this.token}`,
          "Content-Type": "application/json",
        },
      });
    } catch {
      // Includes a sleeping Space that doesn't answer in time.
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
