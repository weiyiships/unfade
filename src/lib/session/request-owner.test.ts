import { randomUUID } from "node:crypto";
import { decodeJwt } from "jose";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearedUserCookie,
  ensureVisitorSession,
  getOwnerFromCookies,
  getRequestOwner,
  USER_COOKIE,
  userSessionCookie,
  VISITOR_COOKIE,
} from "./request-owner";
import {
  issueUserToken,
  USER_SESSION_TTL_SECONDS,
  verifyUserToken,
} from "./user-token";
import {
  issueVisitorToken,
  VISITOR_SESSION_TTL_SECONDS,
} from "./visitor-token";

const SECRET = "test-session-secret-at-least-32-chars!!";
const secretBytes = new TextEncoder().encode(SECRET);

function requestWith(cookie?: string) {
  return new NextRequest("http://localhost/api/anything", {
    headers: cookie ? { cookie: `${VISITOR_COOKIE}=${cookie}` } : {},
  });
}

beforeEach(() => {
  vi.stubEnv("SESSION_SECRET", SECRET);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("getRequestOwner", () => {
  it("returns null without a session cookie", async () => {
    expect(await getRequestOwner(requestWith())).toBeNull();
  });

  it("returns the visitor named by a valid cookie", async () => {
    const visitorId = randomUUID();
    const token = await issueVisitorToken(visitorId, secretBytes);

    expect(await getRequestOwner(requestWith(token))).toEqual({
      kind: "visitor",
      visitorId,
    });
  });

  it("returns null for a tampered or expired cookie", async () => {
    const forged = await issueVisitorToken(
      randomUUID(),
      new TextEncoder().encode("x".repeat(32)),
    );
    const expired = await issueVisitorToken(
      randomUUID(),
      secretBytes,
      new Date(Date.now() - (VISITOR_SESSION_TTL_SECONDS + 60) * 1000),
    );

    expect(await getRequestOwner(requestWith(forged))).toBeNull();
    expect(await getRequestOwner(requestWith(expired))).toBeNull();
    expect(await getRequestOwner(requestWith("not-a-jwt"))).toBeNull();
  });

  it("fails loudly when SESSION_SECRET is missing instead of treating everyone as anonymous", async () => {
    vi.stubEnv("SESSION_SECRET", "");

    await expect(getRequestOwner(requestWith("anything"))).rejects.toThrow(
      /SESSION_SECRET/,
    );
  });
});

describe("ensureVisitorSession", () => {
  it("starts a new visitor with an httpOnly, same-site cookie for 24 hours", async () => {
    const { owner, cookie } = await ensureVisitorSession(requestWith());

    expect(owner.kind).toBe("visitor");
    expect(cookie.name).toBe(VISITOR_COOKIE);
    expect(cookie.options).toEqual({
      httpOnly: true,
      sameSite: "lax",
      secure: false,
      path: "/",
      maxAge: VISITOR_SESSION_TTL_SECONDS,
    });
    expect(await getRequestOwner(requestWith(cookie.value))).toEqual(owner);
  });

  it("marks the cookie secure in production", async () => {
    vi.stubEnv("NODE_ENV", "production");

    const { cookie } = await ensureVisitorSession(requestWith());

    expect(cookie.options.secure).toBe(true);
  });

  it("reuses the visitor id and refreshes the expiry", async () => {
    const visitorId = randomUUID();
    const anHourAgo = new Date(Date.now() - 3600 * 1000);
    const old = await issueVisitorToken(visitorId, secretBytes, anHourAgo);

    const { owner, cookie } = await ensureVisitorSession(requestWith(old));

    expect(owner).toEqual({ kind: "visitor", visitorId });
    expect(decodeJwt(cookie.value).exp).toBeGreaterThan(
      decodeJwt(old).exp ?? Infinity,
    );
  });

  it("starts a new visitor for a tampered cookie", async () => {
    const claimed = randomUUID();
    const forged = await issueVisitorToken(
      claimed,
      new TextEncoder().encode("x".repeat(32)),
    );

    const { owner } = await ensureVisitorSession(requestWith(forged));

    expect(owner).not.toEqual({ kind: "visitor", visitorId: claimed });
  });

  it("gives two new visitors different ids", async () => {
    const a = await ensureVisitorSession(requestWith());
    const b = await ensureVisitorSession(requestWith());

    expect(a.owner).not.toEqual(b.owner);
  });
});

describe("getOwnerFromCookies (#11, Server Components)", () => {
  const jar = (value?: string) => ({
    get: (name: string) =>
      name === VISITOR_COOKIE && value ? { name, value } : undefined,
  });

  it("returns the visitor named by a valid cookie", async () => {
    const visitorId = randomUUID();
    const token = await issueVisitorToken(visitorId, secretBytes);

    expect(await getOwnerFromCookies(jar(token))).toEqual({
      kind: "visitor",
      visitorId,
    });
  });

  it("returns null without a cookie or with a tampered one", async () => {
    expect(await getOwnerFromCookies(jar())).toBeNull();
    expect(await getOwnerFromCookies(jar("not.a.jwt"))).toBeNull();
  });
});

describe("logged-in users (#15)", () => {
  function requestWithCookies(cookies: Record<string, string>) {
    return new NextRequest("http://localhost/api/anything", {
      headers: {
        cookie: Object.entries(cookies)
          .map(([name, value]) => `${name}=${value}`)
          .join("; "),
      },
    });
  }

  it("resolves the user from a valid login cookie", async () => {
    const userId = randomUUID();
    const token = await issueUserToken(userId, secretBytes);

    expect(
      await getRequestOwner(requestWithCookies({ [USER_COOKIE]: token })),
    ).toEqual({ kind: "user", userId });
  });

  it("prefers the user over a visitor cookie on the same request", async () => {
    const userId = randomUUID();
    const cookies = {
      [USER_COOKIE]: await issueUserToken(userId, secretBytes),
      [VISITOR_COOKIE]: await issueVisitorToken(randomUUID(), secretBytes),
    };

    expect(await getRequestOwner(requestWithCookies(cookies))).toEqual({
      kind: "user",
      userId,
    });
  });

  it("falls back to the visitor when the login cookie is invalid", async () => {
    const visitorId = randomUUID();
    const cookies = {
      [USER_COOKIE]: "garbage",
      [VISITOR_COOKIE]: await issueVisitorToken(visitorId, secretBytes),
    };

    expect(await getRequestOwner(requestWithCookies(cookies))).toEqual({
      kind: "visitor",
      visitorId,
    });
  });

  it("won't treat a visitor token in the login cookie as a user", async () => {
    const visitorToken = await issueVisitorToken(randomUUID(), secretBytes);

    expect(
      await getRequestOwner(
        requestWithCookies({ [USER_COOKIE]: visitorToken }),
      ),
    ).toBeNull();
  });

  it("resolves the user in Server Components too", async () => {
    const userId = randomUUID();
    const token = await issueUserToken(userId, secretBytes);

    expect(
      await getOwnerFromCookies({
        get: (name) => (name === USER_COOKIE ? { value: token } : undefined),
      }),
    ).toEqual({ kind: "user", userId });
  });

  it("issues an httpOnly, same-site login cookie that lasts 7 days", async () => {
    const userId = randomUUID();
    const cookie = await userSessionCookie(userId);

    expect(cookie).toMatchObject({
      name: USER_COOKIE,
      options: {
        httpOnly: true,
        sameSite: "lax",
        secure: false,
        path: "/",
        maxAge: USER_SESSION_TTL_SECONDS,
      },
    });
    expect(await verifyUserToken(cookie.value, secretBytes)).toBe(userId);
  });

  it("marks the login cookie secure in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    expect((await userSessionCookie(randomUUID())).options.secure).toBe(true);
  });

  it("clears the login cookie with the same name and path", () => {
    expect(clearedUserCookie()).toEqual({
      name: USER_COOKIE,
      value: "",
      options: {
        httpOnly: true,
        sameSite: "lax",
        secure: false,
        path: "/",
        maxAge: 0,
      },
    });
  });
});
