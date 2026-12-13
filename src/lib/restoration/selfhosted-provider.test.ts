import { describe, expect, it } from "vitest";
import { ProviderError } from "./provider-error";
import { parseSelfhostedEnv, SelfhostedProvider } from "./selfhosted-provider";
import type { RestorationJob } from "./types";

const BASE = "https://someone-unfade.hf.space";
const TOKEN = "restorer_test_token_not_real";
const IMAGE = "https://blob.test/private/original.png?sig=secret";
const ID = "0123456789abcdef0123456789abcdef";

const job: RestorationJob = {
  restorationId: "r1",
  imageUrl: IMAGE,
  steps: [{ kind: "restore" }, { kind: "upscale", factor: 2 }],
  attempt: 1,
  inputSize: { width: 640, height: 480 },
};

type Call = { url: string; init: RequestInit | undefined };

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
    restorer: new SelfhostedProvider({ baseUrl: BASE, token: TOKEN, fetch }),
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

describe("parseSelfhostedEnv", () => {
  it("returns the URL without a trailing slash, and the token", () => {
    expect(
      parseSelfhostedEnv({
        SELFHOSTED_RESTORER_URL: `${BASE}/`,
        SELFHOSTED_RESTORER_TOKEN: TOKEN,
      }),
    ).toEqual({ baseUrl: BASE, token: TOKEN });
  });

  it("allows plain http on localhost", () => {
    expect(
      parseSelfhostedEnv({
        SELFHOSTED_RESTORER_URL: "http://localhost:7860",
        SELFHOSTED_RESTORER_TOKEN: TOKEN,
      }).baseUrl,
    ).toBe("http://localhost:7860");
  });

  it.each([
    [undefined, TOKEN, /SELFHOSTED_RESTORER_URL/],
    ["", TOKEN, /SELFHOSTED_RESTORER_URL/],
    ["http://example.com", TOKEN, /https/],
    [BASE, undefined, /SELFHOSTED_RESTORER_TOKEN/],
    [BASE, "", /SELFHOSTED_RESTORER_TOKEN/],
  ])("rejects url %j with token %j", (url, token, message) => {
    expect(() =>
      parseSelfhostedEnv({
        SELFHOSTED_RESTORER_URL: url,
        SELFHOSTED_RESTORER_TOKEN: token,
      }),
    ).toThrow(message);
  });
});

describe("SelfhostedProvider.start", () => {
  it.each([2, 4] as const)(
    "sends upscale factor %i to the restorer unchanged, and not the input size (#70)",
    async (factor) => {
      const { restorer, calls } = provider(
        json({ id: ID, status: "queued" }, 202),
      );
      await restorer.start({
        ...job,
        steps: [{ kind: "restore" }, { kind: "upscale", factor }],
      });
      const body = JSON.parse(String(calls[0].init?.body));
      expect(body.steps).toEqual([
        { kind: "restore" },
        { kind: "upscale", factor },
      ]);
      expect(body).not.toHaveProperty("inputSize");
    },
  );

  it("posts the image and every step in one job, with the token", async () => {
    const { restorer, calls } = provider(
      json({ id: ID, status: "queued" }, 202),
    );
    await expect(restorer.start(job)).resolves.toBe(`selfhosted:${ID}`);
    expect(calls[0].url).toBe(`${BASE}/jobs`);
    expect(calls[0].init?.method).toBe("POST");
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({
      imageUrl: IMAGE,
      steps: job.steps,
    });
    expect(new Headers(calls[0].init?.headers).get("authorization")).toBe(
      `Bearer ${TOKEN}`,
    );
  });

  it("refuses a job with no steps without calling the restorer", async () => {
    const { restorer, calls } = provider();
    const error = await caught(restorer.start({ ...job, steps: [] }));
    expect(error).toMatchObject({ retryable: false });
    expect(calls).toHaveLength(0);
  });

  it.each([
    [503, true],
    [429, true],
    [401, false],
    [422, false],
  ])("HTTP %i is a ProviderError, retryable %s", async (status, retryable) => {
    const { restorer } = provider(json({ detail: "x" }, status));
    const error = await caught(restorer.start(job));
    expect(error).toBeInstanceOf(ProviderError);
    expect(error).toMatchObject({ retryable });
  });

  it("a network error is retryable", async () => {
    const { restorer } = provider(new TypeError("fetch failed"));
    expect(await caught(restorer.start(job))).toMatchObject({
      retryable: true,
    });
  });

  it("an id the restorer shouldn't send is not retryable", async () => {
    const { restorer } = provider(json({ id: "../x", status: "queued" }, 202));
    expect(await caught(restorer.start(job))).toMatchObject({
      retryable: false,
    });
  });

  it("never puts the image URL in an error message", async () => {
    const { restorer } = provider(json({}, 500));
    const error = await caught(restorer.start(job));
    expect(String((error as Error).message)).not.toContain("blob.test");
  });
});

describe("SelfhostedProvider.getStatus", () => {
  it.each(["queued", "processing"])("%s is processing", async (status) => {
    const { restorer, calls } = provider(json({ id: ID, status }));
    await expect(restorer.getStatus(`selfhosted:${ID}`)).resolves.toEqual({
      status: "processing",
    });
    expect(calls[0].url).toBe(`${BASE}/jobs/${ID}`);
  });

  it("succeeded points at the restorer's output URL", async () => {
    const { restorer } = provider(json({ id: ID, status: "succeeded" }));
    await expect(restorer.getStatus(`selfhosted:${ID}`)).resolves.toEqual({
      status: "succeeded",
      outputUrl: `${BASE}/jobs/${ID}/output`,
    });
  });

  it("failed is a generic failure", async () => {
    const { restorer } = provider(
      json({ id: ID, status: "failed", error: "RuntimeError" }),
    );
    await expect(restorer.getStatus(`selfhosted:${ID}`)).resolves.toEqual({
      status: "failed",
      error: "Restoration failed. Please try again.",
    });
  });

  it("a forgotten job (restarted restorer) fails", async () => {
    const { restorer } = provider(json({ detail: "Unknown job" }, 404));
    await expect(restorer.getStatus(`selfhosted:${ID}`)).resolves.toMatchObject(
      { status: "failed" },
    );
  });

  it("a 5xx is retryable", async () => {
    const { restorer } = provider(json({}, 502));
    expect(await caught(restorer.getStatus(`selfhosted:${ID}`))).toMatchObject({
      retryable: true,
    });
  });

  it.each(["replicate:abc:", `selfhosted:${ID}/../x`, "selfhosted:"])(
    "an id it didn't make (%s) fails without a request",
    async (id) => {
      const { restorer, calls } = provider();
      await expect(restorer.getStatus(id)).resolves.toEqual({
        status: "failed",
        error: "Unknown job",
      });
      expect(calls).toHaveLength(0);
    },
  );

  it("a response for another job fails", async () => {
    const other = "f".repeat(32);
    const { restorer } = provider(json({ id: other, status: "succeeded" }));
    await expect(restorer.getStatus(`selfhosted:${ID}`)).resolves.toMatchObject(
      { status: "failed" },
    );
  });
});

describe("SelfhostedProvider.fetchOutput", () => {
  const outputUrl = `${BASE}/jobs/${ID}/output`;

  it("downloads the PNG with the token", async () => {
    const { restorer, calls } = provider(
      new Response(new Uint8Array([1, 2, 3]), {
        headers: { "content-type": "image/png" },
      }),
    );
    const output = await restorer.fetchOutput(outputUrl);
    expect(output.contentType).toBe("image/png");
    expect(calls[0].url).toBe(outputUrl);
    expect(new Headers(calls[0].init?.headers).get("authorization")).toBe(
      `Bearer ${TOKEN}`,
    );
  });

  it.each([
    `https://evil.test/jobs/${ID}/output`,
    `${BASE}.evil.test/jobs/${ID}/output`,
    `${BASE}/jobs/${ID}/output?x=1`,
    `${BASE}/other`,
  ])("refuses %s without a request", async (url) => {
    const { restorer, calls } = provider();
    expect(await caught(restorer.fetchOutput(url))).toMatchObject({
      retryable: false,
    });
    expect(calls).toHaveLength(0);
  });

  it("refuses a content type we don't store", async () => {
    const { restorer } = provider(
      new Response("<html>", { headers: { "content-type": "text/html" } }),
    );
    expect(await caught(restorer.fetchOutput(outputUrl))).toMatchObject({
      retryable: false,
    });
  });

  it("a 5xx download is retryable", async () => {
    const { restorer } = provider(json({}, 503));
    expect(await caught(restorer.fetchOutput(outputUrl))).toMatchObject({
      retryable: true,
    });
  });
});
