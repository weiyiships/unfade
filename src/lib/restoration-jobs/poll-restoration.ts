import { findOwnedRestoration, type Owner } from "@/lib/db/ownership";
import {
  claimPollLease,
  findRestoration,
  finishRestoration,
  type Outcome,
  releasePollLease,
} from "@/lib/db/restorations";
import type { DbClient, Restoration } from "@/lib/db/types";
import { hasTimedOut, isTerminal } from "@/lib/domain/restoration-status";
import { ProviderError } from "@/lib/restoration/provider-error";
import type { ProviderName } from "@/lib/restoration/provider-names";
import type { RestorationProvider } from "@/lib/restoration/types";
import type { ImageStore } from "@/lib/storage/image-store";
import { type JobResult, toView } from "./restoration-view";
import { USER_MESSAGES } from "./user-messages";

/**
 * How long one poll may hold a job. Covers getStatus (10 s timeout), the
 * output download (45 s), and the copy into our store.
 */
export const POLL_LEASE_MS = 90_000;

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

type PollInput = {
  db: DbClient;
  store: ImageStore;
  providerFor: (name: ProviderName) => RestorationProvider;
  owner: Owner;
  restorationId: string;
  now?: Date;
};

/**
 * `GET /api/restorations/:id` (CLAUDE.md decision 4). Moves an owned job
 * forward by asking its provider, but only while holding the poll lease;
 * any other request gets the stored status.
 */
export async function pollRestoration(input: PollInput): Promise<JobResult> {
  const { db } = input;
  const now = input.now ?? new Date();
  const found = await findOwnedRestoration(
    db,
    input.restorationId,
    input.owner,
  );
  if (!found) return { ok: false, code: "not_found" };
  const row = found.restoration;

  const view = async (fallback: Restoration | null) => ({
    ok: true as const,
    restoration: toView(fallback ?? (await findRestoration(db, row.id)) ?? row),
  });
  const fail = (from: Restoration["status"], error: string) =>
    finishRestoration(db, row.id, from, { status: "failed", error }, now);

  if (isTerminal(row.status)) return view(row);
  if (hasTimedOut(row.createdAt, now)) {
    return view(await fail(row.status, USER_MESSAGES.timedOut));
  }
  // POST /api/restorations is still starting it (or crashed doing so and the
  // timeout will catch it).
  if (row.status === "queued") return view(row);
  if (!row.providerJobId || !row.provider) {
    return view(await fail("processing", USER_MESSAGES.startUnknown));
  }

  const leased = await claimPollLease(db, row.id, now, POLL_LEASE_MS);
  if (!leased) return view(row);

  const provider = input.providerFor(row.provider);
  let outcome: Outcome | { status: "processing"; providerJobId?: string };
  try {
    outcome = await advance(provider, input.store, row.id, row.providerJobId);
  } catch (error) {
    if (error instanceof ProviderError && !error.retryable) {
      outcome = { status: "failed", error: USER_MESSAGES.failed };
    } else {
      await releasePollLease(db, row.id);
      if (error instanceof ProviderError) return view(null);
      throw error;
    }
  }

  if (outcome.status === "processing") {
    return view(await releasePollLease(db, row.id, outcome.providerJobId));
  }
  return view(await finishRestoration(db, row.id, "processing", outcome, now));
}

/** One provider check while holding the lease. Throws ProviderError. */
async function advance(
  provider: RestorationProvider,
  store: ImageStore,
  restorationId: string,
  providerJobId: string,
): Promise<Outcome | { status: "processing"; providerJobId?: string }> {
  const status = await provider.getStatus(providerJobId);
  switch (status.status) {
    case "processing":
      return status;
    case "failed":
      return { status: "failed", error: USER_MESSAGES.failed };
    case "succeeded": {
      // Provider output URLs expire; copy the image into our own storage
      // and never hand the provider's URL on (CLAUDE.md decision 5).
      const output = await provider.fetchOutput(status.outputUrl);
      const resultUrl = await store.put(
        `results/${restorationId}.${EXTENSIONS[output.contentType]}`,
        output.body,
        output.contentType,
      );
      return { status: "succeeded", resultUrl };
    }
  }
}
