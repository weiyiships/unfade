import { jwtVerify, SignJWT } from "jose";
import { z } from "zod";

/** Visitor uploads live for 24 hours (PRD FR-6), and so does the session. */
export const VISITOR_SESSION_TTL_SECONDS = 24 * 60 * 60;

/** Keeps visitor tokens and the future login token (#15) from standing in for each other. */
export const VISITOR_TOKEN_AUDIENCE = "unfade:visitor";

const ALGORITHM = "HS256";
const visitorId = z.uuid();

const toSeconds = (date: Date) => Math.floor(date.getTime() / 1000);

/** Signs a token that names `id` as the visitor, valid for 24 hours from `now`. */
export async function issueVisitorToken(
  id: string,
  secret: Uint8Array,
  now: Date = new Date(),
): Promise<string> {
  const issuedAt = toSeconds(now);
  return new SignJWT({})
    .setProtectedHeader({ alg: ALGORITHM })
    .setSubject(visitorId.parse(id))
    .setAudience(VISITOR_TOKEN_AUDIENCE)
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + VISITOR_SESSION_TTL_SECONDS)
    .sign(secret);
}

/**
 * The visitor id from a valid token, or null for anything else: a bad
 * signature, another algorithm, the wrong audience, a missing or past expiry,
 * or a malformed token. Never throws.
 */
export async function verifyVisitorToken(
  token: string,
  secret: Uint8Array,
  now: Date = new Date(),
): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, secret, {
      algorithms: [ALGORITHM],
      audience: VISITOR_TOKEN_AUDIENCE,
      requiredClaims: ["exp", "sub"],
      currentDate: now,
    });
    const id = visitorId.safeParse(payload.sub);
    return id.success ? id.data : null;
  } catch {
    return null;
  }
}
