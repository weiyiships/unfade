import { issueSubjectToken, verifySubjectToken } from "./subject-token";

/** FR-7: the login cookie expires after 7 days. */
export const USER_SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

export const USER_TOKEN_AUDIENCE = "unfade:user";

/** Signs a login token for `userId`, valid for 7 days from `now`. */
export function issueUserToken(
  userId: string,
  secret: Uint8Array,
  now: Date = new Date(),
): Promise<string> {
  return issueSubjectToken(
    userId,
    { audience: USER_TOKEN_AUDIENCE, ttlSeconds: USER_SESSION_TTL_SECONDS },
    secret,
    now,
  );
}

/** The user id from a valid login token, or null. Never throws. */
export function verifyUserToken(
  token: string,
  secret: Uint8Array,
  now: Date = new Date(),
): Promise<string | null> {
  return verifySubjectToken(token, USER_TOKEN_AUDIENCE, secret, now);
}
