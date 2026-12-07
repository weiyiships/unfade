import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setupTestDb } from "@/lib/db/test-db";
import { beginLoginAttempt, loginSucceeded } from "./login";

const testDb = setupTestDb();

beforeEach(() => {
  vi.stubEnv("SESSION_SECRET", "rate-limit-test-secret-at-least-32-chars");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const T0 = new Date("2026-12-07T12:00:00.000Z");
const at = (ms: number) => new Date(T0.getTime() + ms);

async function fail(email: string, now: Date) {
  return beginLoginAttempt(testDb(), email, now);
}

describe("login attempt limiter (FR-7)", () => {
  it("refuses the 6th failed attempt within 15 minutes", async () => {
    for (let i = 0; i < 5; i++) {
      expect((await fail("a@example.com", at(i * 60_000))).ok).toBe(true);
    }

    expect(await fail("a@example.com", at(10 * 60_000))).toEqual({
      ok: false,
      retryAfterSeconds: 5 * 60,
    });
  });

  it("allows attempts again 15 minutes after the oldest failure", async () => {
    for (let i = 0; i < 5; i++) await fail("b@example.com", at(0));

    expect((await fail("b@example.com", at(15 * 60_000 + 1))).ok).toBe(true);
  });

  it("doesn't count successful logins", async () => {
    for (let i = 0; i < 10; i++) {
      const attempt = await beginLoginAttempt(testDb(), "c@example.com", at(i));
      if (!attempt.ok) throw new Error("expected a slot");
      await loginSucceeded(testDb(), attempt.attempt);
    }

    for (let i = 0; i < 5; i++) {
      expect((await fail("c@example.com", at(100 + i))).ok).toBe(true);
    }
    expect((await fail("c@example.com", at(200))).ok).toBe(false);
  });

  it("limits per email, ignoring case", async () => {
    for (let i = 0; i < 5; i++) await fail("D@Example.com", at(0));

    expect((await fail("d@example.com", at(1))).ok).toBe(false);
    expect((await fail("e@example.com", at(1))).ok).toBe(true);
  });

  it("takes the slot before the password check, so parallel guesses can't slip through", async () => {
    const results = await Promise.all(
      Array.from({ length: 20 }, () => fail("f@example.com", at(0))),
    );

    expect(results.filter((r) => r.ok)).toHaveLength(5);
  });
});
