import { jwtVerify, SignJWT } from "jose";
import { z } from "zod";

const ALGORITHM = "HS256";
const uuid = z.uuid();

const toSeconds = (date: Date) => Math.floor(date.getTime() / 1000);

/**
 * Signs a token naming `subject` (a UUID) for one audience. Audiences keep
 * the visitor and login tokens from standing in for each other.
 */
export async function issueSubjectToken(
  subject: string,
  options: { audience: string; ttlSeconds: number },
  secret: Uint8Array,
  now: Date,
): Promise<string> {
  const issuedAt = toSeconds(now);
  return new SignJWT({})
    .setProtectedHeader({ alg: ALGORITHM })
    .setSubject(uuid.parse(subject))
    .setAudience(options.audience)
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + options.ttlSeconds)
    .sign(secret);
}

/**
 * The subject of a valid token for `audience`, or null for anything else: a
 * bad signature, another algorithm, another audience, a missing or past
 * expiry, a non-UUID subject, or a malformed token. Never throws.
 */
export async function verifySubjectToken(
  token: string,
  audience: string,
  secret: Uint8Array,
  now: Date,
): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, secret, {
      algorithms: [ALGORITHM],
      audience,
      requiredClaims: ["exp", "sub"],
      currentDate: now,
    });
    const subject = uuid.safeParse(payload.sub);
    return subject.success ? subject.data : null;
  } catch {
    return null;
  }
}
