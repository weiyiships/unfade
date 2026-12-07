import { describe, expect, it } from "vitest";
import {
  loginLimitMessage,
  RATE_LIMITS,
  restorationLimitMessage,
  retryAfterSeconds,
} from "./rate-limits";

describe("RATE_LIMITS", () => {
  it("allows 10 restorations an hour (FR-2)", () => {
    expect(RATE_LIMITS.restorations).toEqual({
      limit: 10,
      windowMs: 60 * 60 * 1000,
    });
  });

  it("allows 5 failed logins per 15 minutes (FR-7)", () => {
    expect(RATE_LIMITS.login).toEqual({ limit: 5, windowMs: 15 * 60 * 1000 });
  });
});

describe("retryAfterSeconds", () => {
  const rule = { limit: 2, windowMs: 60_000 };
  const now = new Date("2026-12-07T12:00:00.000Z");
  const ago = (ms: number) => new Date(now.getTime() - ms);

  it("waits until the oldest hit in the window expires", () => {
    expect(retryAfterSeconds([ago(45_000), ago(10_000)], now, rule)).toBe(15);
  });

  it("ignores hits already outside the window", () => {
    expect(
      retryAfterSeconds([ago(90_000), ago(30_000), ago(5_000)], now, rule),
    ).toBe(30);
  });

  it("rounds up and never returns less than 1 second", () => {
    expect(retryAfterSeconds([ago(59_999)], now, rule)).toBe(1);
    expect(retryAfterSeconds([ago(58_500)], now, rule)).toBe(2);
    expect(retryAfterSeconds([], now, rule)).toBe(1);
  });
});

describe("restorationLimitMessage", () => {
  it("names the limit and the wait in whole minutes", () => {
    expect(restorationLimitMessage(30 * 60)).toBe(
      "You've reached the limit of 10 restorations an hour. Try again in 30 minutes.",
    );
  });

  it("rounds up to at least 1 minute", () => {
    expect(restorationLimitMessage(1)).toBe(
      "You've reached the limit of 10 restorations an hour. Try again in 1 minute.",
    );
    expect(restorationLimitMessage(61)).toContain("2 minutes");
  });
});

describe("loginLimitMessage", () => {
  it("says to wait, without saying whether the account exists", () => {
    expect(loginLimitMessage(5 * 60)).toBe(
      "Too many login attempts. Try again in 5 minutes.",
    );
    expect(loginLimitMessage(30)).toBe(
      "Too many login attempts. Try again in 1 minute.",
    );
  });
});
