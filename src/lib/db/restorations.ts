import { and, count, eq, isNull, lt, or } from "drizzle-orm";
import {
  type RestorationStatus,
  transition,
} from "@/lib/domain/restoration-status";
import type { ProviderName } from "@/lib/restoration/provider-names";
import {
  type RestorationOptions,
  type RestorationOptionsInput,
  restorationOptionsSchema,
} from "@/lib/validation/restoration-options";
import * as schema from "./schema";
import type { DbClient, Restoration } from "./types";

/** A row's options_json failed validation; never pass it on to a provider. */
export class InvalidStoredOptionsError extends Error {
  constructor() {
    super("Stored restoration options are invalid");
    this.name = "InvalidStoredOptionsError";
  }
}

/**
 * Creates a `queued` restoration (PRD FR-3: options are saved with the result).
 * Options are parsed here too, so only canonical JSON with defaults applied is
 * written. Throws the ZodError if they are invalid.
 */
export async function insertQueuedRestoration(
  db: DbClient,
  input: { photoId: string; options: RestorationOptionsInput },
): Promise<Restoration> {
  const options = restorationOptionsSchema.parse(input.options);
  const [row] = await db
    .insert(schema.restorations)
    .values({ photoId: input.photoId, optionsJson: options })
    .returning();
  if (!row) throw new Error("Insert returned no restoration");
  return row;
}

/** How many restorations a photo has, this one included (#20). */
export async function countPhotoRestorations(
  db: DbClient,
  photoId: string,
): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(schema.restorations)
    .where(eq(schema.restorations.photoId, photoId));
  return row?.total ?? 0;
}

/** Re-validates options read from `options_json` instead of trusting the column type. */
export function parseStoredOptions(json: unknown): RestorationOptions {
  const result = restorationOptionsSchema.safeParse(json);
  if (!result.success) throw new InvalidStoredOptionsError();
  return result.data;
}

/** The same check for read-only views: invalid options come back as null. */
export function parseStoredOptionsOrNull(
  json: unknown,
): RestorationOptions | null {
  const result = restorationOptionsSchema.safeParse(json);
  return result.success ? result.data : null;
}

/**
 * Status writes. Each checks the move with `transition()` (CLAUDE.md
 * decision 4) and only applies if the row is still in `from`, so a stale
 * request can't overwrite a newer result. Returns null if the row moved on.
 */
function checkedMove(from: RestorationStatus, to: RestorationStatus) {
  const move = transition(from, to);
  if (!move.ok) throw new Error(move.error);
  return move.status;
}

async function updateIfStatus(
  db: DbClient,
  id: string,
  from: RestorationStatus,
  values: Partial<typeof schema.restorations.$inferInsert>,
): Promise<Restoration | null> {
  const [row] = await db
    .update(schema.restorations)
    .set(values)
    .where(
      and(eq(schema.restorations.id, id), eq(schema.restorations.status, from)),
    )
    .returning();
  return row ?? null;
}

/** queued → processing, saving the provider job that now runs it. */
export function markStarted(
  db: DbClient,
  id: string,
  job: { providerJobId: string; provider: ProviderName },
): Promise<Restoration | null> {
  return updateIfStatus(db, id, "queued", {
    status: checkedMove("queued", "processing"),
    providerJobId: job.providerJobId,
    provider: job.provider,
  });
}

export type Outcome =
  | { status: "succeeded"; resultUrl: string }
  | { status: "failed"; error: string };

/** Moves a row from `from` to its final status and releases any poll lease. */
export function finishRestoration(
  db: DbClient,
  id: string,
  from: RestorationStatus,
  outcome: Outcome,
  now: Date,
): Promise<Restoration | null> {
  return updateIfStatus(db, id, from, {
    status: checkedMove(from, outcome.status),
    resultUrl: outcome.status === "succeeded" ? outcome.resultUrl : null,
    error: outcome.status === "failed" ? outcome.error : null,
    completedAt: now,
    pollingUntil: null,
  });
}

/**
 * Claims the poll lease on a processing row: only the caller that gets the
 * row back may call the provider until `now + leaseMs` (CLAUDE.md decision 2).
 * One conditional UPDATE, so two requests can't both win.
 */
export async function claimPollLease(
  db: DbClient,
  id: string,
  now: Date,
  leaseMs: number,
): Promise<Restoration | null> {
  const [row] = await db
    .update(schema.restorations)
    .set({ pollingUntil: new Date(now.getTime() + leaseMs) })
    .where(
      and(
        eq(schema.restorations.id, id),
        eq(schema.restorations.status, "processing"),
        or(
          isNull(schema.restorations.pollingUntil),
          lt(schema.restorations.pollingUntil, now),
        ),
      ),
    )
    .returning();
  return row ?? null;
}

/** Releases the lease, storing a chained provider's next job id if given. */
export function releasePollLease(
  db: DbClient,
  id: string,
  nextProviderJobId?: string,
): Promise<Restoration | null> {
  return updateIfStatus(db, id, "processing", {
    pollingUntil: null,
    ...(nextProviderJobId ? { providerJobId: nextProviderJobId } : {}),
  });
}

export async function findRestoration(
  db: DbClient,
  id: string,
): Promise<Restoration | null> {
  const [row] = await db
    .select()
    .from(schema.restorations)
    .where(eq(schema.restorations.id, id));
  return row ?? null;
}
