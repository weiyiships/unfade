import { randomUUID } from "node:crypto";
import { SignJWT } from "jose";
import { describe, expect, it } from "vitest";
import {
  issueUserToken,
  USER_SESSION_TTL_SECONDS,
  USER_TOKEN_AUDIENCE,
  verifyUserToken,
} from "./user-token";
import { issueVisitorToken, verifyVisitorToken } from "./visitor-token";

const secret = new TextEncoder().encode("a".repeat(32));
const otherSecret = new TextEncoder().encode("b".repeat(32));
const now = new Date("2026-12-07T12:00:00Z");
const seconds = (s: number) => new Date(now.getTime() + s * 1000);

const base64url = (value: object) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

describe("user tokens (FR-7)", () => {
  it("round-trips the user id", async () => {
    const userId = randomUUID();
    const token = await issueUserToken(userId, secret, now);

    expect(await verifyUserToken(token, secret, now)).toBe(userId);
  });

  it("lasts 7 days", async () => {
    expect(USER_SESSION_TTL_SECONDS).toBe(7 * 24 * 60 * 60);
    const token = await issueUserToken(randomUUID(), secret, now);

    expect(
      await verifyUserToken(
        token,
        secret,
        seconds(USER_SESSION_TTL_SECONDS - 1),
      ),
    ).not.toBeNull();
    expect(
      await verifyUserToken(
        token,
        secret,
        seconds(USER_SESSION_TTL_SECONDS + 1),
      ),
    ).toBeNull();
  });

  it("rejects a token signed with another secret", async () => {
    const token = await issueUserToken(randomUUID(), otherSecret, now);
    expect(await verifyUserToken(token, secret, now)).toBeNull();
  });

  it("rejects a token whose payload was edited to another user", async () => {
    const token = await issueUserToken(randomUUID(), secret, now);
    const [header, , signature] = token.split(".");
    const forged = [
      header,
      base64url({
        sub: randomUUID(),
        aud: USER_TOKEN_AUDIENCE,
        exp: Math.floor(now.getTime() / 1000) + 3600,
      }),
      signature,
    ].join(".");

    expect(await verifyUserToken(forged, secret, now)).toBeNull();
  });

  it("rejects an unsigned token", async () => {
    const unsigned = `${base64url({ alg: "none", typ: "JWT" })}.${base64url({
      sub: randomUUID(),
      aud: USER_TOKEN_AUDIENCE,
      exp: Math.floor(now.getTime() / 1000) + 3600,
    })}.`;

    expect(await verifyUserToken(unsigned, secret, now)).toBeNull();
  });

  it("rejects a token without an expiry or with a non-UUID subject", async () => {
    const noExpiry = await new SignJWT({})
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(randomUUID())
      .setAudience(USER_TOKEN_AUDIENCE)
      .sign(secret);
    const badSubject = await new SignJWT({})
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("admin")
      .setAudience(USER_TOKEN_AUDIENCE)
      .setExpirationTime(seconds(3600))
      .sign(secret);

    expect(await verifyUserToken(noExpiry, secret, now)).toBeNull();
    expect(await verifyUserToken(badSubject, secret, now)).toBeNull();
  });

  describe("kept apart from visitor tokens", () => {
    it("won't accept a visitor token as a login", async () => {
      const visitorToken = await issueVisitorToken(randomUUID(), secret, now);
      expect(await verifyUserToken(visitorToken, secret, now)).toBeNull();
    });

    it("can't be used as a visitor token", async () => {
      const userToken = await issueUserToken(randomUUID(), secret, now);
      expect(await verifyVisitorToken(userToken, secret, now)).toBeNull();
    });
  });
});
