import { randomUUID } from "node:crypto";
import { SignJWT } from "jose";
import { describe, expect, it } from "vitest";
import {
  issueVisitorToken,
  VISITOR_SESSION_TTL_SECONDS,
  VISITOR_TOKEN_AUDIENCE,
  verifyVisitorToken,
} from "./visitor-token";

const secret = new TextEncoder().encode("a".repeat(32));
const otherSecret = new TextEncoder().encode("b".repeat(32));
const now = new Date("2026-12-07T12:00:00Z");
const seconds = (s: number) => new Date(now.getTime() + s * 1000);

const base64url = (value: object) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

describe("visitor tokens", () => {
  it("round-trips the visitor id", async () => {
    const visitorId = randomUUID();
    const token = await issueVisitorToken(visitorId, secret, now);

    expect(await verifyVisitorToken(token, secret, now)).toBe(visitorId);
  });

  it("is still valid just before it expires", async () => {
    const visitorId = randomUUID();
    const token = await issueVisitorToken(visitorId, secret, now);

    expect(
      await verifyVisitorToken(
        token,
        secret,
        seconds(VISITOR_SESSION_TTL_SECONDS - 1),
      ),
    ).toBe(visitorId);
  });

  it("rejects an expired token", async () => {
    const token = await issueVisitorToken(randomUUID(), secret, now);

    expect(
      await verifyVisitorToken(
        token,
        secret,
        seconds(VISITOR_SESSION_TTL_SECONDS + 1),
      ),
    ).toBeNull();
  });

  it("lasts 24 hours", () => {
    expect(VISITOR_SESSION_TTL_SECONDS).toBe(24 * 60 * 60);
  });

  it("rejects a token signed with another secret", async () => {
    const token = await issueVisitorToken(randomUUID(), otherSecret, now);

    expect(await verifyVisitorToken(token, secret, now)).toBeNull();
  });

  it("rejects a token whose payload was edited to another visitor", async () => {
    const token = await issueVisitorToken(randomUUID(), secret, now);
    const [header, , signature] = token.split(".");
    const forged = [
      header,
      base64url({
        sub: randomUUID(),
        aud: VISITOR_TOKEN_AUDIENCE,
        iat: Math.floor(now.getTime() / 1000),
        exp: Math.floor(now.getTime() / 1000) + 3600,
      }),
      signature,
    ].join(".");

    expect(await verifyVisitorToken(forged, secret, now)).toBeNull();
  });

  it("rejects a token with the wrong audience", async () => {
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(randomUUID())
      .setAudience("unfade:user")
      .setIssuedAt(now)
      .setExpirationTime(seconds(3600))
      .sign(secret);

    expect(await verifyVisitorToken(token, secret, now)).toBeNull();
  });

  it("rejects an unsigned token", async () => {
    const unsigned = `${base64url({ alg: "none", typ: "JWT" })}.${base64url({
      sub: randomUUID(),
      aud: VISITOR_TOKEN_AUDIENCE,
      exp: Math.floor(now.getTime() / 1000) + 3600,
    })}.`;

    expect(await verifyVisitorToken(unsigned, secret, now)).toBeNull();
  });

  it("rejects a token without an expiry", async () => {
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(randomUUID())
      .setAudience(VISITOR_TOKEN_AUDIENCE)
      .sign(secret);

    expect(await verifyVisitorToken(token, secret, now)).toBeNull();
  });

  it("rejects a subject that isn't a UUID", async () => {
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("' or 1=1 --")
      .setAudience(VISITOR_TOKEN_AUDIENCE)
      .setExpirationTime(seconds(3600))
      .sign(secret);

    expect(await verifyVisitorToken(token, secret, now)).toBeNull();
  });

  it.each(["", "garbage", "a.b.c", "x".repeat(5000)])(
    "returns null for a malformed token %#",
    async (token) => {
      expect(await verifyVisitorToken(token, secret, now)).toBeNull();
    },
  );
});
