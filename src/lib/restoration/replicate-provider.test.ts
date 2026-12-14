import { describe, expect, it } from "vitest";
import canceled from "./fixtures/replicate/canceled.json";
import failed from "./fixtures/replicate/failed.json";
import processing from "./fixtures/replicate/processing.json";
import starting from "./fixtures/replicate/starting.json";
import succeededArray from "./fixtures/replicate/succeeded-array.json";
import succeededNoOutput from "./fixtures/replicate/succeeded-no-output.json";
import succeeded from "./fixtures/replicate/succeeded.json";
import { ProviderError } from "./provider-error";
import { REPLICATE_MODELS } from "./replicate-models";
import {
  describeReplicateProgress,
  parseReplicateEnv,
  predictionSchema,
  ReplicateProvider,
} from "./replicate-provider";
import type { RestorationJob } from "./types";

const TOKEN = "r8_test_token_not_real";
const IMAGE = "https://blob.test/private/original.png?sig=secret";
const API = "https://api.replicate.com/v1/predictions";
const PREDICTION_ID = starting.id;

const job: RestorationJob = {
  restorationId: "r1",
  imageUrl: IMAGE,
  steps: [{ kind: "restore" }],
  attempt: 1,
  inputSize: { width: 640, height: 480 },
};

type Call = { url: string; init: RequestInit | undefined };

/** A fetch that replays canned responses in order and records each request. */
function fakeFetch(...responses: Array<Response | Error>) {
  const calls: Call[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    calls.push({ url: String(input), init });
    const next = responses.shift();
    if (next === undefined) throw new Error("Unexpected fetch");
    if (next instanceof Error) throw next;
    return next;
  };
  return { fetch, calls };
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function provider(...responses: Array<Response | Error>) {
  const { fetch, calls } = fakeFetch(...responses);
  return {
    replicate: new ReplicateProvider({ apiToken: TOKEN, fetch }),
    calls,
  };
}

async function caught(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("Expected a rejection");
}

function without<T extends object>(value: T, key: keyof T) {
  return Object.fromEntries(Object.entries(value).filter(([k]) => k !== key));
}

describe("parseReplicateEnv", () => {
  it("returns the API token", () => {
    expect(parseReplicateEnv({ REPLICATE_API_TOKEN: TOKEN })).toEqual({
      apiToken: TOKEN,
    });
  });

  it.each([undefined, ""])("rejects a missing token (%j)", (value) => {
    expect(() => parseReplicateEnv({ REPLICATE_API_TOKEN: value })).toThrow(
      /REPLICATE_API_TOKEN is not set/,
    );
  });
});

describe("predictionSchema", () => {
  it.each([
    ["starting", starting],
    ["processing", processing],
    ["succeeded", succeeded],
    ["succeeded with array output", succeededArray],
    ["failed", failed],
    ["canceled", canceled],
  ])("accepts a %s prediction", (_name, fixture) => {
    expect(predictionSchema.safeParse(fixture).success).toBe(true);
  });

  it("keeps id, status, and output", () => {
    expect(predictionSchema.parse(succeeded)).toMatchObject({
      id: succeeded.id,
      status: "succeeded",
      output: succeeded.output,
    });
  });

  it("treats a missing output as null", () => {
    expect(
      predictionSchema.parse(without(starting, "output")).output,
    ).toBeNull();
  });

  it("rejects an unknown status", () => {
    expect(
      predictionSchema.safeParse({ ...processing, status: "exploded" }).success,
    ).toBe(false);
  });

  it("rejects a non-https output URL", () => {
    expect(
      predictionSchema.safeParse({
        ...succeeded,
        output: "http://replicate.delivery/x.png",
      }).success,
    ).toBe(false);
  });

  it("rejects an id that can't sit inside a provider job id", () => {
    expect(
      predictionSchema.safeParse({ ...processing, id: "a:b" }).success,
    ).toBe(false);
  });

  it("rejects an output URL outside Replicate's delivery hosts", () => {
    expect(
      predictionSchema.safeParse({
        ...succeeded,
        output: "https://attacker.test/out.png",
      }).success,
    ).toBe(false);
  });

  it("accepts output on a replicate.delivery subdomain", () => {
    expect(
      predictionSchema.safeParse({
        ...succeeded,
        output: "https://pbxt.replicate.delivery/abc/out.png",
      }).success,
    ).toBe(true);
  });

  it("rejects a prediction without an id", () => {
    expect(predictionSchema.safeParse(without(processing, "id")).success).toBe(
      false,
    );
  });
});

describe("ReplicateProvider.start", () => {
  it("creates a prediction for the first step and encodes its id", async () => {
    const { replicate, calls } = provider(json(starting, 201));

    expect(await replicate.start(job)).toBe(`replicate:${PREDICTION_ID}:`);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(API);
    expect(calls[0].init?.method).toBe("POST");
    expect(new Headers(calls[0].init?.headers).get("authorization")).toBe(
      `Bearer ${TOKEN}`,
    );
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({
      version: REPLICATE_MODELS.restore.version,
      input: REPLICATE_MODELS.restore.buildInput(IMAGE, { kind: "restore" }),
    });
  });

  it("rejects a job with no steps without calling Replicate", async () => {
    const { replicate, calls } = provider();
    const error = await caught(replicate.start({ ...job, steps: [] }));
    expect(error).toBeInstanceOf(ProviderError);
    expect(calls).toHaveLength(0);
  });

  it.each([
    ["HTTP 500", json({ detail: "boom" }, 500), true],
    ["HTTP 503", json({ detail: "busy" }, 503), true],
    ["HTTP 429", json({ detail: "slow down" }, 429), true],
    ["a network error", new TypeError("fetch failed"), true],
    ["HTTP 401", json({ detail: "bad token" }, 401), false],
    ["HTTP 422", json({ detail: "bad input" }, 422), false],
    ["a malformed body", json({ nope: true }, 201), false],
  ])("throws a ProviderError on %s", async (_name, response, retryable) => {
    const { replicate } = provider(response);
    const error = await caught(replicate.start(job));
    expect(error).toBeInstanceOf(ProviderError);
    expect(error).toMatchObject({ retryable });
  });

  it("never puts the token or image URL in an error message", async () => {
    const { replicate } = provider(json({ detail: `${TOKEN} ${IMAGE}` }, 422));
    const error = await caught(replicate.start(job));
    expect(String(error)).not.toContain(TOKEN);
    expect(String(error)).not.toContain(IMAGE);
  });
});

describe("ReplicateProvider.getStatus (single step)", () => {
  const id = `replicate:${PREDICTION_ID}:`;

  it("sets a timeout on every request", async () => {
    const { replicate, calls } = provider(json(processing));
    await replicate.getStatus(id);
    expect(calls[0].init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("throws a retryable error when the request times out", async () => {
    const { replicate } = provider(
      new DOMException("The operation timed out.", "TimeoutError"),
    );
    const error = await caught(replicate.getStatus(id));
    expect(error).toBeInstanceOf(ProviderError);
    expect(error).toMatchObject({ retryable: true });
  });

  it.each([
    ["HTTP 401", 401],
    ["HTTP 403", 403],
  ])("throws a non-retryable error on %s", async (_name, status) => {
    const { replicate } = provider(json({ detail: "no" }, status));
    const error = await caught(replicate.getStatus(id));
    expect(error).toBeInstanceOf(ProviderError);
    expect(error).toMatchObject({ retryable: false });
  });

  it("fetches the prediction with the token", async () => {
    const { replicate, calls } = provider(json(processing));
    await replicate.getStatus(id);
    expect(calls[0].url).toBe(`${API}/${PREDICTION_ID}`);
    expect(new Headers(calls[0].init?.headers).get("authorization")).toBe(
      `Bearer ${TOKEN}`,
    );
  });

  it.each([
    ["starting", starting],
    ["processing", processing],
  ])("reports %s as processing", async (_name, fixture) => {
    const { replicate } = provider(json(fixture));
    expect(await replicate.getStatus(id)).toEqual({ status: "processing" });
  });

  it("reports succeeded with the output URL", async () => {
    const { replicate } = provider(json(succeeded));
    expect(await replicate.getStatus(id)).toEqual({
      status: "succeeded",
      outputUrl: succeeded.output,
    });
  });

  it("uses the last URL when the output is an array", async () => {
    const { replicate } = provider(json(succeededArray));
    expect(await replicate.getStatus(id)).toEqual({
      status: "succeeded",
      outputUrl: succeededArray.output.at(-1),
    });
  });

  it("reports failed when a succeeded prediction has no output", async () => {
    const { replicate } = provider(json(succeededNoOutput));
    expect(await replicate.getStatus(id)).toMatchObject({ status: "failed" });
  });

  it.each([
    ["failed", failed],
    ["canceled", canceled],
  ])(
    "reports %s as failed without Replicate's error text",
    async (_n, fixture) => {
      const { replicate } = provider(json(fixture));
      const status = await replicate.getStatus(id);
      expect(status).toMatchObject({ status: "failed" });
      expect(JSON.stringify(status)).not.toContain("CUDA");
    },
  );

  it("reports failed for a prediction Replicate doesn't know (404)", async () => {
    const { replicate } = provider(json({ detail: "Not found" }, 404));
    expect(await replicate.getStatus(id)).toMatchObject({ status: "failed" });
  });

  it("reports failed for a malformed prediction", async () => {
    const { replicate } = provider(json({ status: "succeeded" }));
    expect(await replicate.getStatus(id)).toMatchObject({ status: "failed" });
  });

  it.each([
    ["HTTP 500", json({}, 500)],
    ["HTTP 429", json({}, 429)],
    ["a network error", new TypeError("fetch failed")],
  ])(
    "throws a retryable error on %s instead of failing the job",
    async (_name, response) => {
      const { replicate } = provider(response);
      const error = await caught(replicate.getStatus(id));
      expect(error).toBeInstanceOf(ProviderError);
      expect(error).toMatchObject({ retryable: true });
    },
  );

  it.each(["nope", "fake-r1.0.0.ok", "replicate:", "replicate:abc:sharpen"])(
    "reports an unknown job for %j without calling Replicate",
    async (badId) => {
      const { replicate, calls } = provider();
      expect(await replicate.getStatus(badId)).toEqual({
        status: "failed",
        error: "Unknown job",
      });
      expect(calls).toHaveLength(0);
    },
  );
});

describe("ReplicateProvider chained steps", () => {
  const NEXT_ID = "nextprediction123";
  const nextStarting = { ...starting, id: NEXT_ID };

  it("starts only the first step and keeps the rest in the job id", async () => {
    const { replicate, calls } = provider(json(starting, 201));
    const id = await replicate.start({
      ...job,
      steps: [
        { kind: "restore" },
        { kind: "faces" },
        { kind: "upscale", factor: 4 },
      ],
    });
    expect(id).toBe(`replicate:${PREDICTION_ID}:faces,upscale-4`);
    expect(calls).toHaveLength(1);
  });

  it("starts the next step on the previous output and returns the new job id", async () => {
    const { replicate, calls } = provider(
      json(succeeded),
      json(nextStarting, 201),
    );

    expect(
      await replicate.getStatus(`replicate:${PREDICTION_ID}:faces,upscale-4`),
    ).toEqual({
      status: "processing",
      providerJobId: `replicate:${NEXT_ID}:upscale-4`,
    });
    expect(calls).toHaveLength(2);
    expect(calls[1].url).toBe(API);
    expect(calls[1].init?.method).toBe("POST");
    expect(JSON.parse(String(calls[1].init?.body))).toEqual({
      version: REPLICATE_MODELS.faces.version,
      input: REPLICATE_MODELS.faces.buildInput(succeeded.output, {
        kind: "faces",
      }),
    });
  });

  it("passes the upscale factor to the last step", async () => {
    const { replicate, calls } = provider(
      json(succeeded),
      json(nextStarting, 201),
    );
    await replicate.getStatus(`replicate:${PREDICTION_ID}:upscale-4`);
    expect(JSON.parse(String(calls[1].init?.body)).input).toEqual(
      REPLICATE_MODELS.upscale.buildInput(succeeded.output, {
        kind: "upscale",
        factor: 4,
      }),
    );
  });

  it.each([2, 4] as const)(
    "sends Real-ESRGAN scale %i for a chained upscale step (#70)",
    async (factor) => {
      const { replicate, calls } = provider(
        json(succeeded),
        json(nextStarting, 201),
      );
      await replicate.getStatus(`replicate:${PREDICTION_ID}:upscale-${factor}`);
      const body = JSON.parse(String(calls[1].init?.body));
      expect(body.version).toBe(REPLICATE_MODELS.upscale.version);
      expect(body.version).toMatch(/^nightmareai\/real-esrgan:/);
      expect(body.input).toMatchObject({
        image: succeeded.output,
        scale: factor,
      });
    },
  );

  it.each([2, 4] as const)(
    "sends scale %i when upscaling is the only step (#70)",
    async (factor) => {
      const { replicate, calls } = provider(json(starting, 201));
      await replicate.start({
        ...job,
        steps: [{ kind: "upscale", factor }],
      });
      expect(JSON.parse(String(calls[0].init?.body)).input).toMatchObject({
        scale: factor,
      });
    },
  );

  it("never sends the input size to Replicate", async () => {
    const { replicate, calls } = provider(json(starting, 201));
    await replicate.start(job);
    expect(String(calls[0].init?.body)).not.toContain("inputSize");
  });

  it("reports succeeded only after the last step", async () => {
    const { replicate, calls } = provider(json(succeeded));
    expect(await replicate.getStatus(`replicate:${NEXT_ID}:`)).toEqual({
      status: "succeeded",
      outputUrl: succeeded.output,
    });
    expect(calls).toHaveLength(1);
  });

  it("keeps the job id while a middle step is still running", async () => {
    const { replicate } = provider(json(processing));
    expect(
      await replicate.getStatus(`replicate:${PREDICTION_ID}:faces`),
    ).toEqual({ status: "processing" });
  });

  it("fails the job without starting later steps when a step fails", async () => {
    const { replicate, calls } = provider(json(failed));
    expect(
      await replicate.getStatus(`replicate:${PREDICTION_ID}:faces`),
    ).toMatchObject({ status: "failed" });
    expect(calls).toHaveLength(1);
  });

  it("throws a retryable error if the next step can't be started yet", async () => {
    const { replicate } = provider(json(succeeded), json({}, 503));
    const error = await caught(
      replicate.getStatus(`replicate:${PREDICTION_ID}:faces`),
    );
    expect(error).toBeInstanceOf(ProviderError);
    expect(error).toMatchObject({ retryable: true });
  });

  it.each([
    ["HTTP 422", json({ detail: "bad input" }, 422)],
    ["a malformed body", json({ nope: true }, 201)],
  ])(
    "throws a non-retryable error if the next step is rejected (%s)",
    async (_name, response) => {
      const { replicate } = provider(json(succeeded), response);
      const error = await caught(
        replicate.getStatus(`replicate:${PREDICTION_ID}:faces`),
      );
      expect(error).toBeInstanceOf(ProviderError);
      expect(error).toMatchObject({ retryable: false });
    },
  );
});

describe("describeReplicateProgress (#73)", () => {
  it("counts the steps still to start after the running prediction", () => {
    expect(
      describeReplicateProgress(`replicate:${PREDICTION_ID}:faces,upscale-4`),
    ).toEqual({ remainingSteps: 2 });
    expect(
      describeReplicateProgress(`replicate:${PREDICTION_ID}:upscale-2`),
    ).toEqual({ remainingSteps: 1 });
    expect(describeReplicateProgress(`replicate:${PREDICTION_ID}:`)).toEqual({
      remainingSteps: 0,
    });
  });

  it("follows the job id a chained getStatus hands back", async () => {
    const { replicate } = provider(
      json(succeeded),
      json({ ...starting, id: "nextprediction123" }, 201),
    );
    const next = await replicate.getStatus(
      `replicate:${PREDICTION_ID}:faces,upscale-4`,
    );
    expect(next.status).toBe("processing");
    if (next.status !== "processing" || !next.providerJobId) {
      throw new Error("Expected a new job id");
    }
    expect(describeReplicateProgress(next.providerJobId)).toEqual({
      remainingSteps: 1,
    });
  });

  it("returns null for ids it can't read, without leaking anything", () => {
    expect(describeReplicateProgress("job-1")).toBeNull();
    expect(describeReplicateProgress("selfhosted:abc")).toBeNull();
    expect(
      describeReplicateProgress(`replicate:${PREDICTION_ID}:sharpen`),
    ).toBeNull();
  });
});

describe("ReplicateProvider.fetchOutput (#11)", () => {
  const OUTPUT = "https://replicate.delivery/xezq/abc/output.png";
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

  function image(contentType: string, status = 200) {
    return new Response(png, {
      status,
      headers: { "content-type": contentType },
    });
  }

  async function bytes(body: ReadableStream<Uint8Array>) {
    return new Uint8Array(await new Response(body).arrayBuffer());
  }

  it("downloads the output with the API token", async () => {
    const { replicate, calls } = provider(image("image/png"));

    const output = await replicate.fetchOutput(OUTPUT);

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(OUTPUT);
    expect(new Headers(calls[0].init?.headers).get("authorization")).toBe(
      `Bearer ${TOKEN}`,
    );
    expect(output.contentType).toBe("image/png");
    expect(await bytes(output.body)).toEqual(png);
  });

  it("drops content-type parameters", async () => {
    const { replicate } = provider(image("image/webp; charset=binary"));
    expect((await replicate.fetchOutput(OUTPUT)).contentType).toBe(
      "image/webp",
    );
  });

  it.each([
    "https://evil.example/output.png",
    "http://replicate.delivery/output.png",
    "https://replicate.delivery.evil.example/output.png",
    "not a url",
  ])("refuses %s without sending the token", async (url) => {
    const { replicate, calls } = provider();

    const error = await caught(replicate.fetchOutput(url));

    expect(error).toBeInstanceOf(ProviderError);
    expect(error).toMatchObject({ retryable: false });
    expect(calls).toHaveLength(0);
  });

  it("refuses a response that isn't a JPEG, PNG, or WebP image", async () => {
    const { replicate } = provider(image("text/html"));
    expect(await caught(replicate.fetchOutput(OUTPUT))).toMatchObject({
      retryable: false,
    });
  });

  it.each([
    [500, true],
    [429, true],
    [404, false],
    [410, false],
  ])("treats HTTP %i as retryable: %s", async (status, retryable) => {
    const { replicate } = provider(image("image/png", status));
    const error = await caught(replicate.fetchOutput(OUTPUT));
    expect(error).toBeInstanceOf(ProviderError);
    expect(error).toMatchObject({ retryable });
  });

  it("treats a network error as retryable", async () => {
    const { replicate } = provider(new TypeError("fetch failed"));
    expect(await caught(replicate.fetchOutput(OUTPUT))).toMatchObject({
      retryable: true,
    });
  });

  it("never puts the output URL in an error message", async () => {
    const { replicate } = provider(image("image/png", 500));
    const error = await caught(replicate.fetchOutput(OUTPUT));
    expect(String(error)).not.toContain("replicate.delivery");
  });
});
