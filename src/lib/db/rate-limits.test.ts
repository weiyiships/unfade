import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { RATE_LIMITS } from "@/lib/domain/rate-limits";
import { PG, pgErrorCode } from "./pg-error";
import { consumeRateLimit, refundRateLimit } from "./rate-limits";
import { rateLimits } from "./schema";
import { setupTestDb } from "./test-db";

const testDb = setupTestDb();

const HOUR = RATE_LIMITS.restorations.windowMs;
const T0 = new Date("2026-12-07T12:00:00.000Z");
const at = (ms: number) => new Date(T0.getTime() + ms);

let n = 0;
const freshKey = () => `key-hash-${++n}`;

const consume = (key: string, now: Date) =>
  consumeRateLimit(testDb(), "restorations", key, now);

describe("consumeRateLimit", () => {
  it("allows up to the limit, then refuses with a retry-after", async () => {
    const key = freshKey();
    for (let i = 0; i < 10; i++) {
      expect(await consume(key, at(i * 60_000))).toEqual({ ok: true });
    }

    // The oldest hit (T0) leaves the window an hour after T0.
    expect(await consume(key, at(30 * 60_000))).toEqual({
      ok: false,
      retryAfterSeconds: 30 * 60,
    });
  });

  it("lets exactly 10 of 15 concurrent restorations through", async () => {
    const key = freshKey();

    const results = await Promise.all(
      Array.from({ length: 15 }, () => consume(key, at(0))),
    );

    expect(results.filter((r) => r.ok)).toHaveLength(10);
  });

  it("frees a slot an hour after the oldest hit, not at the top of the hour", async () => {
    const key = freshKey();
    // 10 hits at 12:50, the end of a clock hour.
    for (let i = 0; i < 10; i++) await consume(key, at(50 * 60_000));

    // 13:05 is a new clock hour, but still inside the sliding window.
    expect((await consume(key, at(65 * 60_000))).ok).toBe(false);
    // 13:50 plus a millisecond: the 12:50 hits have left the window.
    expect((await consume(key, at(50 * 60_000 + HOUR + 1))).ok).toBe(true);
  });

  it("keeps keys and buckets apart", async () => {
    const key = freshKey();
    for (let i = 0; i < 10; i++) await consume(key, at(0));

    expect((await consume(freshKey(), at(0))).ok).toBe(true);
    expect((await consumeRateLimit(testDb(), "login", key, at(0))).ok).toBe(
      true,
    );
  });

  it("stores no more hits than the limit", async () => {
    const key = freshKey();
    for (let i = 0; i < 25; i++) await consume(key, at(i));

    const [row] = await testDb()
      .select()
      .from(rateLimits)
      .where(sql`${rateLimits.keyHash} = ${key}`);
    expect(row.hits).toHaveLength(10);
  });

  it("rejects a bucket outside the enum", async () => {
    expect(
      await pgErrorCode(
        testDb().execute(
          sql`insert into rate_limits (bucket, key_hash, hits) values ('uploads', 'k', '{}')`,
        ),
      ),
    ).toBe(PG.invalidTextRepresentation);
  });
});

describe("refundRateLimit", () => {
  it("gives back one hit so a refunded attempt doesn't count", async () => {
    const key = freshKey();
    for (let i = 0; i < 4; i++) {
      await consumeRateLimit(testDb(), "login", key, at(i));
    }
    const fifth = at(10);
    expect(await consumeRateLimit(testDb(), "login", key, fifth)).toEqual({
      ok: true,
    });
    expect((await consumeRateLimit(testDb(), "login", key, at(11))).ok).toBe(
      false,
    );

    await refundRateLimit(testDb(), "login", key, fifth);

    expect((await consumeRateLimit(testDb(), "login", key, at(12))).ok).toBe(
      true,
    );
  });

  it("removes only one hit when several share a timestamp", async () => {
    const key = freshKey();
    await consume(key, at(0));
    await consume(key, at(0));

    await refundRateLimit(testDb(), "restorations", key, at(0));

    const [row] = await testDb()
      .select()
      .from(rateLimits)
      .where(sql`${rateLimits.keyHash} = ${key}`);
    expect(row.hits).toHaveLength(1);
  });

  it("does nothing for an unknown key", async () => {
    await expect(
      refundRateLimit(testDb(), "login", freshKey(), at(0)),
    ).resolves.toBeUndefined();
  });
});
