import { and, eq, sql } from "drizzle-orm";
import {
  RATE_LIMITS,
  type RateLimitBucket,
  retryAfterSeconds,
} from "@/lib/domain/rate-limits";
import { rateLimits } from "./schema";
import type { DbClient } from "./types";

export type RateLimitResult =
  { ok: true } | { ok: false; retryAfterSeconds: number };

const at = (date: Date) => sql`${date.toISOString()}::timestamptz`;

/**
 * Takes one slot for `keyHash` if fewer than `limit` hits are in the window.
 *
 * One statement: ON CONFLICT DO UPDATE locks the row and re-checks `setWhere`
 * against its latest version, so concurrent requests can't both take the
 * last slot. Hits that left the window are dropped on each write.
 */
export async function consumeRateLimit(
  db: DbClient,
  bucket: RateLimitBucket,
  keyHash: string,
  now: Date,
): Promise<RateLimitResult> {
  const rule = RATE_LIMITS[bucket];
  const windowStart = new Date(now.getTime() - rule.windowMs);
  const inWindow = sql`(select h from unnest(${rateLimits.hits}) as h where h > ${at(windowStart)})`;

  const taken = await db
    .insert(rateLimits)
    .values({ bucket, keyHash, hits: [now], updatedAt: now })
    .onConflictDoUpdate({
      target: [rateLimits.bucket, rateLimits.keyHash],
      set: {
        hits: sql`array(${inWindow} order by 1) || ${at(now)}`,
        updatedAt: now,
      },
      setWhere: sql`(select count(*) from ${inWindow} as w) < ${rule.limit}`,
    })
    .returning({ bucket: rateLimits.bucket });
  if (taken.length > 0) return { ok: true };

  const [row] = await db
    .select({ hits: rateLimits.hits })
    .from(rateLimits)
    .where(and(eq(rateLimits.bucket, bucket), eq(rateLimits.keyHash, keyHash)));
  return {
    ok: false,
    retryAfterSeconds: retryAfterSeconds(row?.hits ?? [], now, rule),
  };
}

/** Gives back the slot taken at `hitAt` (one hit, even if others share it). */
export async function refundRateLimit(
  db: DbClient,
  bucket: RateLimitBucket,
  keyHash: string,
  hitAt: Date,
): Promise<void> {
  await db
    .update(rateLimits)
    .set({
      hits: sql`(
        select coalesce(array_agg(h order by h), '{}'::timestamptz[])
        from (
          select h, row_number() over (partition by h) as n
          from unnest(${rateLimits.hits}) as h
        ) as numbered
        where not (h = ${at(hitAt)} and n = 1)
      )`,
    })
    .where(and(eq(rateLimits.bucket, bucket), eq(rateLimits.keyHash, keyHash)));
}
