import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import type { Owner } from "@/lib/db/ownership";
import { restorations } from "@/lib/db/schema";
import { setupTestDb } from "@/lib/db/test-db";
import { RESTORATION_TIMEOUT_MS } from "@/lib/domain/restoration-status";
import { FakeProvider } from "@/lib/restoration/fake-provider";
import failedPrediction from "@/lib/restoration/fixtures/replicate/failed.json";
import processingPrediction from "@/lib/restoration/fixtures/replicate/processing.json";
import startingPrediction from "@/lib/restoration/fixtures/replicate/starting.json";
import succeededPrediction from "@/lib/restoration/fixtures/replicate/succeeded.json";
import { ProviderError } from "@/lib/restoration/provider-error";
import { ReplicateProvider } from "@/lib/restoration/replicate-provider";
import type {
  ProviderStatus,
  RestorationProvider,
} from "@/lib/restoration/types";
import type { FakeImageStore } from "@/lib/storage/fake-image-store";
import { POLL_LEASE_MS, pollRestoration } from "./poll-restoration";
import { createOwnedPhoto, PNG, stubProvider, visitor } from "./test-helpers";
import { USER_MESSAGES } from "./user-messages";

const testDb = setupTestDb();

const T0 = new Date("2026-12-07T12:00:00.000Z");
const at = (ms: number) => new Date(T0.getTime() + ms);

/** A processing restoration created at T0, as startRestoration leaves it. */
async function processingRestoration(
  values: Partial<typeof restorations.$inferInsert> = {},
) {
  const owner = visitor();
  const { photo, store } = await createOwnedPhoto(testDb(), owner);
  const [row] = await testDb()
    .insert(restorations)
    .values({
      photoId: photo.id,
      optionsJson: { restore: true, faces: false, colorize: false },
      status: "processing",
      providerJobId: "job-1",
      provider: "replicate",
      createdAt: T0,
      ...values,
    })
    .returning();
  if (!row) throw new Error("Insert returned nothing");
  return { row, owner, store };
}

function poll(input: {
  id: string;
  owner: Owner;
  store: FakeImageStore;
  provider: RestorationProvider;
  now?: Date;
}) {
  return pollRestoration({
    db: testDb(),
    store: input.store,
    providerFor: () => input.provider,
    owner: input.owner,
    restorationId: input.id,
    now: input.now ?? at(5_000),
  });
}

async function storedRow(id: string) {
  const [row] = await testDb()
    .select()
    .from(restorations)
    .where(eq(restorations.id, id));
  if (!row) throw new Error("Row is gone");
  return row;
}

describe("pollRestoration", () => {
  it("returns not_found for another visitor's restoration without calling the provider", async () => {
    const { row, store } = await processingRestoration();
    const provider = stubProvider();

    expect(
      await poll({ id: row.id, owner: visitor(), store, provider }),
    ).toEqual({ ok: false, code: "not_found" });
    expect(provider.getStatus).not.toHaveBeenCalled();
  });

  it("keeps a processing job and releases the lease", async () => {
    const { row, owner, store } = await processingRestoration();
    const provider = stubProvider();

    const result = await poll({ id: row.id, owner, store, provider });

    expect(result).toEqual({
      ok: true,
      restoration: {
        id: row.id,
        status: "processing",
        error: null,
        resultImageUrl: null,
        steps: null,
      },
    });
    expect(provider.getStatus).toHaveBeenCalledWith("job-1");
    expect((await storedRow(row.id)).pollingUntil).toBeNull();
  });

  it("stores the next step's provider job id from a chained provider", async () => {
    const { row, owner, store } = await processingRestoration();
    const provider = stubProvider({
      getStatus: async (): Promise<ProviderStatus> => ({
        status: "processing",
        providerJobId: "job-2",
      }),
    });

    await poll({ id: row.id, owner, store, provider });

    expect(await storedRow(row.id)).toMatchObject({
      status: "processing",
      providerJobId: "job-2",
      pollingUntil: null,
    });
  });

  it("copies a succeeded output into our store and serves it from our route", async () => {
    const { row, owner, store } = await processingRestoration();
    const provider = stubProvider({
      getStatus: async (): Promise<ProviderStatus> => ({
        status: "succeeded",
        outputUrl: "https://replicate.delivery/out.png",
      }),
    });

    const result = await poll({ id: row.id, owner, store, provider });

    expect(provider.fetchOutput).toHaveBeenCalledWith(
      "https://replicate.delivery/out.png",
    );
    expect(result).toEqual({
      ok: true,
      restoration: {
        id: row.id,
        status: "succeeded",
        error: null,
        resultImageUrl: `/api/restorations/${row.id}/image`,
        steps: null,
      },
    });
    const stored = await storedRow(row.id);
    expect(stored.resultUrl).not.toContain("replicate.delivery");
    expect(stored.resultUrl).toContain(`results/${row.id}.png`);
    expect(stored.completedAt).toEqual(at(5_000));
    expect(stored.pollingUntil).toBeNull();
    const image = await store.read(stored.resultUrl ?? "");
    expect(
      new Uint8Array(await new Response(image?.body).arrayBuffer()),
    ).toEqual(PNG);
  });

  it("replaces provider error text with a user-safe message", async () => {
    const { row, owner, store } = await processingRestoration();
    const provider = stubProvider({
      getStatus: async (): Promise<ProviderStatus> => ({
        status: "failed",
        error: "CUDA out of memory at https://replicate.delivery/x",
      }),
    });

    const result = await poll({ id: row.id, owner, store, provider });

    expect(result).toMatchObject({
      ok: true,
      restoration: { status: "failed", error: USER_MESSAGES.failed },
    });
    expect(await storedRow(row.id)).toMatchObject({
      status: "failed",
      error: USER_MESSAGES.failed,
      completedAt: at(5_000),
    });
  });

  it("keeps processing on a retryable error and releases the lease", async () => {
    const { row, owner, store } = await processingRestoration();
    const provider = stubProvider({
      getStatus: async () => {
        throw new ProviderError("HTTP 503", { retryable: true });
      },
    });

    const result = await poll({ id: row.id, owner, store, provider });

    expect(result).toMatchObject({ restoration: { status: "processing" } });
    expect(await storedRow(row.id)).toMatchObject({
      status: "processing",
      providerJobId: "job-1",
      pollingUntil: null,
    });
  });

  it("keeps processing when downloading the output fails with a retryable error", async () => {
    const { row, owner, store } = await processingRestoration();
    const provider = stubProvider({
      getStatus: async (): Promise<ProviderStatus> => ({
        status: "succeeded",
        outputUrl: "https://replicate.delivery/out.png",
      }),
      fetchOutput: async () => {
        throw new ProviderError("HTTP 502", { retryable: true });
      },
    });

    const result = await poll({ id: row.id, owner, store, provider });

    expect(result).toMatchObject({ restoration: { status: "processing" } });
    expect((await storedRow(row.id)).resultUrl).toBeNull();
  });

  it("fails on a non-retryable error", async () => {
    const { row, owner, store } = await processingRestoration();
    const provider = stubProvider({
      getStatus: async () => {
        throw new ProviderError("HTTP 422", { retryable: false });
      },
    });

    expect(await poll({ id: row.id, owner, store, provider })).toMatchObject({
      restoration: { status: "failed", error: USER_MESSAGES.failed },
    });
  });

  it("releases the lease and rethrows an unexpected error", async () => {
    const { row, owner, store } = await processingRestoration();
    const provider = stubProvider({
      getStatus: async () => {
        throw new Error("bug");
      },
    });

    await expect(poll({ id: row.id, owner, store, provider })).rejects.toThrow(
      "bug",
    );
    expect(await storedRow(row.id)).toMatchObject({
      status: "processing",
      pollingUntil: null,
    });
  });

  it("fails a job past the timeout without calling the provider", async () => {
    const { row, owner, store } = await processingRestoration();
    const provider = stubProvider();

    const result = await poll({
      id: row.id,
      owner,
      store,
      provider,
      now: at(RESTORATION_TIMEOUT_MS + 1),
    });

    expect(result).toMatchObject({
      restoration: { status: "failed", error: USER_MESSAGES.timedOut },
    });
    expect(provider.getStatus).not.toHaveBeenCalled();
  });

  it("fails a processing row with no provider job id", async () => {
    const { row, owner, store } = await processingRestoration({
      providerJobId: null,
    });
    const provider = stubProvider();

    expect(await poll({ id: row.id, owner, store, provider })).toMatchObject({
      restoration: { status: "failed", error: USER_MESSAGES.startUnknown },
    });
    expect(provider.getStatus).not.toHaveBeenCalled();
  });

  it("leaves a fresh queued row alone, and fails it once timed out", async () => {
    const { row, owner, store } = await processingRestoration({
      status: "queued",
      providerJobId: null,
      provider: null,
    });
    const provider = stubProvider();

    expect(await poll({ id: row.id, owner, store, provider })).toMatchObject({
      restoration: { status: "queued" },
    });
    expect(
      await poll({
        id: row.id,
        owner,
        store,
        provider,
        now: at(RESTORATION_TIMEOUT_MS + 1),
      }),
    ).toMatchObject({ restoration: { status: "failed" } });
    expect(provider.getStatus).not.toHaveBeenCalled();
  });

  it("returns a finished row as stored without calling the provider", async () => {
    const { row, owner, store } = await processingRestoration({
      status: "succeeded",
      resultUrl: "https://blob.example/results/x.png",
    });
    const provider = stubProvider();

    expect(await poll({ id: row.id, owner, store, provider })).toMatchObject({
      restoration: {
        status: "succeeded",
        resultImageUrl: `/api/restorations/${row.id}/image`,
        steps: null,
      },
    });
    expect(provider.getStatus).not.toHaveBeenCalled();
  });

  describe("poll lease (CLAUDE.md decision 2)", () => {
    it("only the lease holder calls the provider when two polls race", async () => {
      const { row, owner, store } = await processingRestoration();
      let release = () => {};
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const provider = stubProvider({
        getStatus: async (): Promise<ProviderStatus> => {
          await gate;
          return { status: "processing", providerJobId: "job-2" };
        },
      });

      const first = poll({ id: row.id, owner, store, provider });
      // Let the first poll claim the lease before the second one looks.
      await new Promise((resolve) => setTimeout(resolve, 50));
      const second = await poll({ id: row.id, owner, store, provider });
      release();
      await first;

      expect(provider.getStatus).toHaveBeenCalledTimes(1);
      expect(second).toMatchObject({ restoration: { status: "processing" } });
      expect((await storedRow(row.id)).providerJobId).toBe("job-2");
    });

    it("lets the next poll in once an abandoned lease has expired", async () => {
      const { row, owner, store } = await processingRestoration({
        pollingUntil: at(5_000 + POLL_LEASE_MS),
      });
      const provider = stubProvider();

      await poll({ id: row.id, owner, store, provider, now: at(5_000) });
      expect(provider.getStatus).not.toHaveBeenCalled();

      await poll({
        id: row.id,
        owner,
        store,
        provider,
        now: at(5_000 + POLL_LEASE_MS + 1),
      });
      expect(provider.getStatus).toHaveBeenCalledTimes(1);
    });

    it("doesn't overwrite a row that already succeeded", async () => {
      const { row, owner, store } = await processingRestoration();
      const provider = stubProvider({
        getStatus: async (): Promise<ProviderStatus> => {
          // Another request finished the job while this one held a stale lease.
          await testDb()
            .update(restorations)
            .set({
              status: "succeeded",
              resultUrl: "https://blob.example/results/winner.png",
            })
            .where(eq(restorations.id, row.id));
          return { status: "failed", error: "late" };
        },
      });

      const result = await poll({ id: row.id, owner, store, provider });

      expect(result).toMatchObject({ restoration: { status: "succeeded" } });
      expect(await storedRow(row.id)).toMatchObject({
        status: "succeeded",
        resultUrl: "https://blob.example/results/winner.png",
      });
    });
  });

  describe("per-step progress (#73)", () => {
    const OPTIONS = {
      restore: true,
      faces: true,
      colorize: false,
      upscale: 4 as const,
    };
    const FIRST = startingPrediction.id;
    const NEXT = "nextprediction123";

    /** The real Replicate adapter over canned HTTP fixtures; no network. */
    function replicate(...bodies: Array<{ body: unknown; status?: number }>) {
      return new ReplicateProvider({
        apiToken: "r8_test_token_not_real",
        fetch: async () => {
          const next = bodies.shift();
          if (!next) throw new Error("Unexpected fetch");
          return new Response(JSON.stringify(next.body), {
            status: next.status ?? 200,
            headers: { "content-type": "application/json" },
          });
        },
      });
    }

    function expectNoProviderDetails(result: unknown) {
      const text = JSON.stringify(result);
      expect(text).not.toContain(FIRST);
      expect(text).not.toContain(NEXT);
      expect(text).not.toMatch(/replicate|https?:/i);
    }

    it("shows the running step while Replicate works on it", async () => {
      const { row, owner, store } = await processingRestoration({
        optionsJson: OPTIONS,
        providerJobId: `replicate:${FIRST}:faces,upscale-4`,
      });

      const result = await poll({
        id: row.id,
        owner,
        store,
        provider: replicate({ body: processingPrediction }),
      });

      expect(result).toMatchObject({
        ok: true,
        restoration: {
          status: "processing",
          steps: [
            { kind: "restore", status: "processing" },
            { kind: "faces", status: "queued" },
            { kind: "upscale", factor: 4, status: "queued" },
          ],
        },
      });
      expectNoProviderDetails(result);
    });

    it("moves to the next step when Replicate chains it", async () => {
      const { row, owner, store } = await processingRestoration({
        optionsJson: OPTIONS,
        providerJobId: `replicate:${FIRST}:faces,upscale-4`,
      });

      const result = await poll({
        id: row.id,
        owner,
        store,
        provider: replicate(
          { body: succeededPrediction },
          { body: { ...startingPrediction, id: NEXT }, status: 201 },
        ),
      });

      expect(result).toMatchObject({
        restoration: {
          status: "processing",
          steps: [
            { kind: "restore", status: "completed" },
            { kind: "faces", status: "processing" },
            { kind: "upscale", factor: 4, status: "queued" },
          ],
        },
      });
      expectNoProviderDetails(result);
    });

    it("marks the step that failed", async () => {
      const { row, owner, store } = await processingRestoration({
        optionsJson: OPTIONS,
        providerJobId: `replicate:${FIRST}:upscale-4`,
      });

      const result = await poll({
        id: row.id,
        owner,
        store,
        provider: replicate({ body: failedPrediction }),
      });

      expect(result).toMatchObject({
        restoration: {
          status: "failed",
          error: USER_MESSAGES.failed,
          steps: [
            { kind: "restore", status: "completed" },
            { kind: "faces", status: "failed" },
            { kind: "upscale", factor: 4, status: "queued" },
          ],
        },
      });
      expectNoProviderDetails(result);
    });

    it("marks every step completed when the last one succeeds", async () => {
      const { row, owner, store } = await processingRestoration({
        optionsJson: OPTIONS,
        providerJobId: `replicate:${FIRST}:`,
      });
      const provider = replicate({ body: succeededPrediction });
      // The download itself is covered above; serve a canned image.
      provider.fetchOutput = async () => ({
        body: new Response(PNG).body ?? new ReadableStream(),
        contentType: "image/png",
      });

      const result = await poll({ id: row.id, owner, store, provider });

      expect(result).toMatchObject({
        restoration: {
          status: "succeeded",
          steps: [
            { kind: "restore", status: "completed" },
            { kind: "faces", status: "completed" },
            { kind: "upscale", factor: 4, status: "completed" },
          ],
        },
      });
    });

    it("returns the stored step to a poll without the lease", async () => {
      const { row, owner, store } = await processingRestoration({
        optionsJson: OPTIONS,
        providerJobId: `replicate:${FIRST}:upscale-4`,
        pollingUntil: at(POLL_LEASE_MS),
      });
      const provider = stubProvider();

      const result = await poll({ id: row.id, owner, store, provider });

      expect(provider.getStatus).not.toHaveBeenCalled();
      expect(result).toMatchObject({
        restoration: {
          steps: [
            { kind: "restore", status: "completed" },
            { kind: "faces", status: "processing" },
            { kind: "upscale", factor: 4, status: "queued" },
          ],
        },
      });
    });

    it.each(["selfhosted", "fake"] as const)(
      "has no per-step status for %s, only the job status",
      async (providerName) => {
        const { row, owner, store } = await processingRestoration({
          optionsJson: OPTIONS,
          provider: providerName,
          providerJobId: `${providerName}:${"a".repeat(32)}`,
        });

        const result = await poll({
          id: row.id,
          owner,
          store,
          provider: stubProvider(),
        });

        expect(result).toMatchObject({
          restoration: { status: "processing", steps: null },
        });
      },
    );
  });

  it("runs end to end with FakeProvider", async () => {
    const { row, owner, store } = await processingRestoration();
    const fake = new FakeProvider({ processingMs: 0 });
    const providerJobId = await fake.start({
      restorationId: row.id,
      imageUrl: "https://fake-store.test/originals/a.jpg",
      steps: [{ kind: "restore" }],
      attempt: 1,
      inputSize: { width: 640, height: 480 },
    });
    await testDb()
      .update(restorations)
      .set({ providerJobId, provider: "fake" })
      .where(eq(restorations.id, row.id));

    const result = await poll({ id: row.id, owner, store, provider: fake });

    expect(result).toMatchObject({ restoration: { status: "succeeded" } });
  });
});
