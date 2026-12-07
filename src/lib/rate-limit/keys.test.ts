import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clientIp,
  loginLimitKey,
  rateLimitKey,
  restorationLimitKey,
} from "./keys";

beforeEach(() => {
  vi.stubEnv("SESSION_SECRET", "rate-limit-test-secret-at-least-32-chars");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const headers = (values: Record<string, string>) => new Headers(values);
const visitor = { kind: "visitor", visitorId: "v1" } as const;

describe("clientIp", () => {
  it("reads the first address from x-vercel-forwarded-for", () => {
    expect(
      clientIp(headers({ "x-vercel-forwarded-for": "203.0.113.7, 10.0.0.1" })),
    ).toBe("203.0.113.7");
  });

  it("ignores a spoofed x-forwarded-for", () => {
    expect(
      clientIp(
        headers({
          "x-forwarded-for": "198.51.100.1",
          "x-vercel-forwarded-for": "203.0.113.7",
        }),
      ),
    ).toBe("203.0.113.7");
    expect(clientIp(headers({ "x-forwarded-for": "198.51.100.1" }))).toBe(
      "unknown",
    );
  });

  it("falls back to one shared bucket outside Vercel", () => {
    expect(clientIp(headers({}))).toBe("unknown");
    expect(clientIp(headers({ "x-vercel-forwarded-for": " " }))).toBe(
      "unknown",
    );
  });
});

describe("rateLimitKey", () => {
  it("stores only an HMAC of the key", () => {
    const key = rateLimitKey("ip:203.0.113.7");
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(key).not.toContain("203.0.113.7");
  });

  it("is stable for the same secret and changes with the secret", () => {
    const before = rateLimitKey("ip:203.0.113.7");
    expect(rateLimitKey("ip:203.0.113.7")).toBe(before);
    vi.stubEnv("SESSION_SECRET", "another-secret-that-is-at-least-32-chars");
    expect(rateLimitKey("ip:203.0.113.7")).not.toBe(before);
  });
});

describe("restorationLimitKey", () => {
  const from = (ip: string) => headers({ "x-vercel-forwarded-for": ip });

  it("limits visitors by IP, so a new visitor cookie doesn't reset it", () => {
    const other = { kind: "visitor", visitorId: "v2" } as const;
    expect(restorationLimitKey(visitor, from("203.0.113.7"))).toBe(
      restorationLimitKey(other, from("203.0.113.7")),
    );
    expect(restorationLimitKey(visitor, from("203.0.113.7"))).not.toBe(
      restorationLimitKey(visitor, from("203.0.113.8")),
    );
  });

  it("limits account users by user id, wherever they connect from", () => {
    const user = { kind: "user", userId: "u1" } as const;
    expect(restorationLimitKey(user, from("203.0.113.7"))).toBe(
      restorationLimitKey(user, from("198.51.100.9")),
    );
    expect(restorationLimitKey(user, from("203.0.113.7"))).not.toBe(
      restorationLimitKey(visitor, from("203.0.113.7")),
    );
  });
});

describe("loginLimitKey", () => {
  it("ignores case and surrounding spaces in the email", () => {
    expect(loginLimitKey(" Grandma@Example.com ")).toBe(
      loginLimitKey("grandma@example.com"),
    );
  });

  it("never contains the email", () => {
    expect(loginLimitKey("grandma@example.com")).not.toContain("grandma");
  });
});
