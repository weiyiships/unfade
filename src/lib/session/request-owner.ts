import "server-only";
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import type { Owner } from "@/lib/db/ownership";
import { parseSessionEnv } from "./session-env";
import {
  issueUserToken,
  USER_SESSION_TTL_SECONDS,
  verifyUserToken,
} from "./user-token";
import {
  issueVisitorToken,
  VISITOR_SESSION_TTL_SECONDS,
  verifyVisitorToken,
} from "./visitor-token";

export const VISITOR_COOKIE = "unfade_visitor";
/** The login cookie (FR-7, #15). */
export const USER_COOKIE = "unfade_session";

export type SessionCookie = {
  name: string;
  value: string;
  options: {
    httpOnly: true;
    sameSite: "lax";
    secure: boolean;
    path: "/";
    maxAge: number;
  };
};

// Read per call so tests (and a rotated secret after a redeploy) see the
// current value. Throws if SESSION_SECRET is missing: a misconfigured server
// must not quietly treat every visitor as anonymous.
const sessionSecret = () => parseSessionEnv(process.env).secret;

/** The part of a cookie store we read: `request.cookies` or `await cookies()`. */
export type CookieReader = {
  get(name: string): { value: string } | undefined;
};

function cookieOptions(maxAge: number): SessionCookie["options"] {
  return {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge,
  };
}

async function visitorIdFrom(
  cookies: CookieReader,
  secret: Uint8Array,
): Promise<string | null> {
  const token = cookies.get(VISITOR_COOKIE)?.value;
  return token ? verifyVisitorToken(token, secret) : null;
}

/**
 * Who the request acts for, or null if nobody: the logged-in user if the
 * login cookie is valid, otherwise the visitor.
 */
export function getRequestOwner(request: NextRequest): Promise<Owner | null> {
  return getOwnerFromCookies(request.cookies);
}

/** The same lookup for Server Components, given `await cookies()`. */
export async function getOwnerFromCookies(
  cookies: CookieReader,
): Promise<Owner | null> {
  const secret = sessionSecret();
  const userToken = cookies.get(USER_COOKIE)?.value;
  const userId = userToken ? await verifyUserToken(userToken, secret) : null;
  if (userId) return { kind: "user", userId };
  const visitorId = await visitorIdFrom(cookies, secret);
  return visitorId ? { kind: "visitor", visitorId } : null;
}

/** The login cookie for `userId`, set by signup and login. */
export async function userSessionCookie(
  userId: string,
): Promise<SessionCookie> {
  return {
    name: USER_COOKIE,
    value: await issueUserToken(userId, sessionSecret()),
    options: cookieOptions(USER_SESSION_TTL_SECONDS),
  };
}

/** Logout: the same cookie, emptied and expired. The visitor cookie stays. */
export function clearedUserCookie(): SessionCookie {
  return { name: USER_COOKIE, value: "", options: cookieOptions(0) };
}

/**
 * The visitor for this request, starting a new one if the cookie is missing
 * or invalid. Always returns a fresh cookie with the same visitor id, so the
 * 24-hour window slides with activity. The caller sets it on its response.
 */
export async function ensureVisitorSession(
  request: NextRequest,
): Promise<{ owner: Owner; cookie: SessionCookie }> {
  const secret = sessionSecret();
  const visitorId =
    (await visitorIdFrom(request.cookies, secret)) ?? randomUUID();
  return {
    owner: { kind: "visitor", visitorId },
    cookie: {
      name: VISITOR_COOKIE,
      value: await issueVisitorToken(visitorId, secret),
      options: cookieOptions(VISITOR_SESSION_TTL_SECONDS),
    },
  };
}
