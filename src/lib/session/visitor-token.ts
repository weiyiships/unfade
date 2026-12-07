import { issueSubjectToken, verifySubjectToken } from "./subject-token";

/** Visitor uploads live for 24 hours (PRD FR-6), and so does the session. */
export const VISITOR_SESSION_TTL_SECONDS = 24 * 60 * 60;

/** Keeps visitor tokens and login tokens (#15) from standing in for each other. */
export const VISITOR_TOKEN_AUDIENCE = "unfade:visitor";

/** Signs a token that names `id` as the visitor, valid for 24 hours from `now`. */
export function issueVisitorToken(
  id: string,
  secret: Uint8Array,
  now: Date = new Date(),
): Promise<string> {
  return issueSubjectToken(
    id,
    {
      audience: VISITOR_TOKEN_AUDIENCE,
      ttlSeconds: VISITOR_SESSION_TTL_SECONDS,
    },
    secret,
    now,
  );
}

/** The visitor id from a valid visitor token, or null. Never throws. */
export function verifyVisitorToken(
  token: string,
  secret: Uint8Array,
  now: Date = new Date(),
): Promise<string | null> {
  return verifySubjectToken(token, VISITOR_TOKEN_AUDIENCE, secret, now);
}
