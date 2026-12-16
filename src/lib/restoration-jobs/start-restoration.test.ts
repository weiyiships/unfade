import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { restorations } from "@/lib/db/schema";
import { setupTestDb } from "@/lib/db/test-db";
import { FakeProvider } from "@/lib/restoration/fake-provider";
import { ProviderError } from "@/lib/restoration/provider-error";
import type { RestorationJob } from "@/lib/restoration/types";
import { pollRestoration } from "./poll-restoration";
import { startRestoration } from "./start-restoration";
import { createOwnedPhoto, stubProvider, visitor } from "./test-helpers";
import { USER_MESSAGES } from "./user-messages";

const testDb = setupTestDb();

const allow = vi.fn(async () => ({ ok: true as const }));

async function storedRow(id: string) {
  const [row] = await testDb()
    .select()
    .from(restorations)
    .where(eq(restorations.id, id));
  return row;
}

describe("startRestoration", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("creates a row and starts the provider job with the ordered steps", async () => {
    const owner = visitor();
    const { photo, store } = await createOwnedPhoto(testDb(), owner);
    const provider = stubProvider();

    const result = await startRestoration({
      db: testDb(),
      store,
      provider,
      providerName: "replicate",
      owner,
      photoId: photo.id,
      checkLimit: allow,
      options: { upscale: 2, faces: true },
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.restoration).toEqual({
      id: expect.any(String),
      status: "processing",
      error: null,
      resultImageUrl: null,
      steps: null,
    });
    expect(provider.start).toHaveBeenCalledWith({
      restorationId: result.restoration.id,
      imageUrl: await store.providerUrl(photo.originalUrl),
      steps: [
        { kind: "restore" },
        { kind: "faces" },
        { kind: "upscale", factor: 2 },
      ],
      attempt: 1,
      inputSize: { width: 640, height: 480 },
    });
    expect(await storedRow(result.restoration.id)).toMatchObject({
      photoId: photo.id,
      status: "processing",
      providerJobId: "job-1",
      provider: "replicate",
      optionsJson: { restore: true, faces: true, colorize: false, upscale: 2 },
    });
  });

  it("starts every rerun from the original photo, so upscaling never compounds (#70)", async () => {
    const owner = visitor();
    const { photo, store } = await createOwnedPhoto(testDb(), owner);
    const provider = stubProvider();
    for (const upscale of [4, 4] as const) {
      await startRestoration({
        db: testDb(),
        store,
        provider,
        providerName: "fake",
        owner,
        photoId: photo.id,
        checkLimit: allow,
        options: { upscale },
      });
    }

    const original = await store.providerUrl(photo.originalUrl);
    for (const [job] of provider.start.mock.calls) {
      expect(job.imageUrl).toBe(original);
      expect(job.inputSize).toEqual({ width: 640, height: 480 });
    }
    expect(provider.start).toHaveBeenCalledTimes(2);
  });

  it("numbers each restoration of a photo, so the fake can fail only the first (#20)", async () => {
    const owner = visitor();
    const { photo, store } = await createOwnedPhoto(testDb(), owner);
    const { photo: other } = await createOwnedPhoto(testDb(), owner, store);
    const provider = stubProvider();
    const start = (photoId: string) =>
      startRestoration({
        db: testDb(),
        store,
        provider,
        providerName: "fake",
        owner,
        photoId,
        checkLimit: allow,
        options: {},
      });

    await start(photo.id);
    await start(photo.id);
    await start(other.id);

    expect(provider.start.mock.calls.map(([job]) => job.attempt)).toEqual([
      1, 2, 1,
    ]);
  });

  it("starts every run from the original photo, never from a previous result (#69)", async () => {
    const owner = visitor();
    const { photo, store } = await createOwnedPhoto(testDb(), owner);
    const fake = new FakeProvider({ processingMs: 0 });
    const jobs: RestorationJob[] = [];
    const provider = stubProvider({
      start: async (job) => {
        jobs.push(job);
        return fake.start(job);
      },
      getStatus: (id) => fake.getStatus(id),
      fetchOutput: (url) => fake.fetchOutput(url),
    });
    const run = async () => {
      const started = await startRestoration({
        db: testDb(),
        store,
        provider,
        providerName: "fake",
        owner,
        photoId: photo.id,
        checkLimit: allow,
        options: { upscale: 2 },
      });
      if (!started.ok) throw new Error("Start was refused");
      const polled = await pollRestoration({
        db: testDb(),
        store,
        providerFor: () => provider,
        owner,
        restorationId: started.restoration.id,
      });
      if (!polled.ok) throw new Error("Poll was refused");
      return storedRow(polled.restoration.id);
    };

    const first = await run();
    expect(first?.status).toBe("succeeded");
    const firstResult = first?.resultUrl;
    expect(firstResult).toEqual(expect.any(String));
    const second = await run();
    expect(second?.status).toBe("succeeded");

    const original = await store.providerUrl(photo.originalUrl);
    expect(jobs.map((job) => job.imageUrl)).toEqual([original, original]);
    expect(jobs[1]?.imageUrl).not.toBe(
      await store.providerUrl(firstResult ?? ""),
    );
    // A 2x rerun after a 2x result is 2x of the original, not 4x: the job's
    // input is the original and its only scale step is the one asked for.
    const scale = (job: RestorationJob | undefined) =>
      (job?.steps ?? []).reduce(
        (factor, step) =>
          step.kind === "upscale" ? factor * step.factor : factor,
        1,
      );
    expect(scale(jobs[1])).toBe(2);
  });

  it("turns general restoration on by default (FR-2)", async () => {
    const owner = visitor();
    const { photo, store } = await createOwnedPhoto(testDb(), owner);
    const provider = stubProvider();

    await startRestoration({
      db: testDb(),
      store,
      provider,
      providerName: "fake",
      owner,
      photoId: photo.id,
      checkLimit: allow,
      options: {},
    });

    expect(provider.start).toHaveBeenCalledWith(
      expect.objectContaining({ steps: [{ kind: "restore" }] }),
    );
  });

  it("returns not_found for another visitor's photo without starting anything", async () => {
    const { photo, store } = await createOwnedPhoto(testDb(), visitor());
    const provider = stubProvider();

    const result = await startRestoration({
      db: testDb(),
      store,
      provider,
      providerName: "fake",
      owner: visitor(),
      photoId: photo.id,
      checkLimit: allow,
      options: {},
    });

    expect(result).toEqual({ ok: false, code: "not_found" });
    expect(provider.start).not.toHaveBeenCalled();
    expect(
      await testDb()
        .select()
        .from(restorations)
        .where(eq(restorations.photoId, photo.id)),
    ).toEqual([]);
  });

  it.each([
    [
      "a retryable ProviderError",
      new ProviderError("HTTP 503", { retryable: true }),
      USER_MESSAGES.startUnavailable,
    ],
    [
      "a non-retryable ProviderError",
      new ProviderError("HTTP 422", { retryable: false }),
      USER_MESSAGES.startRefused,
    ],
    ["an unexpected error", new Error("boom"), USER_MESSAGES.startUnknown],
  ])(
    "marks the row failed with a message for %s",
    async (_, error, message) => {
      const owner = visitor();
      const { photo, store } = await createOwnedPhoto(testDb(), owner);
      const provider = stubProvider({
        start: async () => {
          throw error;
        },
      });
      vi.spyOn(console, "error").mockImplementation(() => {});

      const result = await startRestoration({
        db: testDb(),
        store,
        provider,
        providerName: "fake",
        owner,
        photoId: photo.id,
        checkLimit: allow,
        options: {},
      });

      expect(result).toEqual({
        ok: true,
        restoration: {
          id: expect.any(String),
          status: "failed",
          error: message,
          resultImageUrl: null,
          steps: null,
        },
      });
      if (!result.ok) return;
      const row = await storedRow(result.restoration.id);
      expect(row).toMatchObject({
        status: "failed",
        providerJobId: null,
        error: message,
      });
      expect(row.completedAt).toBeInstanceOf(Date);
    },
  );

  it("reports a storage failure as unknown, not as an outage", async () => {
    const owner = visitor();
    const { photo, store } = await createOwnedPhoto(testDb(), owner);
    vi.spyOn(store, "providerUrl").mockRejectedValue(new Error("presign"));
    const provider = stubProvider();
    vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await startRestoration({
      db: testDb(),
      store,
      provider,
      providerName: "fake",
      owner,
      photoId: photo.id,
      checkLimit: allow,
      options: {},
    });

    expect(result).toMatchObject({
      ok: true,
      restoration: { status: "failed", error: USER_MESSAGES.startUnknown },
    });
    expect(provider.start).not.toHaveBeenCalled();
  });

  it("logs unexpected start errors by name only, and non-retryable provider errors, but not retryable ones", async () => {
    const owner = visitor();
    const { photo, store } = await createOwnedPhoto(testDb(), owner);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const run = (error: Error) =>
      startRestoration({
        db: testDb(),
        store,
        provider: stubProvider({
          start: async () => {
            throw error;
          },
        }),
        providerName: "fake",
        owner,
        photoId: photo.id,
        checkLimit: allow,
        options: {},
      });

    // A transient outage is expected and the user is told to retry.
    await run(new ProviderError("HTTP 503", { retryable: true }));
    expect(logged).not.toHaveBeenCalled();

    await run(new Error("secret https://blob.example/x.jpg"));
    expect(logged).toHaveBeenCalledTimes(1);
    const line = String(logged.mock.calls[0][0]);
    expect(JSON.parse(line)).toMatchObject({
      event: "restorations.start_job",
      errorName: "Error",
    });
    expect(line).not.toContain("secret");

    // A refused job (revoked token, unexpected response) is a likely misconfiguration.
    await run(new ProviderError("HTTP 401 secret", { retryable: false }));
    expect(logged).toHaveBeenCalledTimes(2);
    const refused = String(logged.mock.calls[1][0]);
    expect(JSON.parse(refused)).toMatchObject({
      event: "restorations.start_job",
      errorName: "ProviderError",
    });
    expect(refused).not.toContain("secret");
  });

  describe("rate limit (#19)", () => {
    it("refuses without creating a row or calling the provider", async () => {
      const owner = visitor();
      const { photo, store } = await createOwnedPhoto(testDb(), owner);
      const provider = stubProvider();

      const result = await startRestoration({
        db: testDb(),
        store,
        provider,
        providerName: "fake",
        owner,
        photoId: photo.id,
        options: {},
        checkLimit: async () => ({ ok: false, retryAfterSeconds: 120 }),
      });

      expect(result).toEqual({
        ok: false,
        code: "rate_limited",
        retryAfterSeconds: 120,
      });
      expect(provider.start).not.toHaveBeenCalled();
      expect(
        await testDb()
          .select()
          .from(restorations)
          .where(eq(restorations.photoId, photo.id)),
      ).toEqual([]);
    });

    it("doesn't use up the limit for a photo the caller doesn't own", async () => {
      const { photo, store } = await createOwnedPhoto(testDb(), visitor());
      const checkLimit = vi.fn(async () => ({ ok: true as const }));

      await startRestoration({
        db: testDb(),
        store,
        provider: stubProvider(),
        providerName: "fake",
        owner: visitor(),
        photoId: photo.id,
        options: {},
        checkLimit,
      });

      expect(checkLimit).not.toHaveBeenCalled();
    });
  });
});
