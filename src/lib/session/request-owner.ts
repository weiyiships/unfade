import "server-only";
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import type { Owner } from "@/lib/db/ownership";
import { parseSessionEnv } from "./session-env";
import {
  issueVisitorToken,
  VISITOR_SESSION_TTL_SECONDS,
  verifyVisitorToken,
} from "./visitor-token";

export const VISITOR_COOKIE = "unfade_visitor";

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

async function visitorIdFrom(
  request: NextRequest,
  secret: Uint8Array,
): Promise<string | null> {
  const token = request.cookies.get(VISITOR_COOKIE)?.value;
  return token ? verifyVisitorToken(token, secret) : null;
}

/**
 * Who the request acts for, or null if nobody. Account users (#15) will be
 * resolved here from the login cookie before falling back to the visitor.
 */
export async function getRequestOwner(
  request: NextRequest,
): Promise<Owner | null> {
  const visitorId = await visitorIdFrom(request, sessionSecret());
  return visitorId ? { kind: "visitor", visitorId } : null;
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
  const visitorId = (await visitorIdFrom(request, secret)) ?? randomUUID();
  return {
    owner: { kind: "visitor", visitorId },
    cookie: {
      name: VISITOR_COOKIE,
      value: await issueVisitorToken(visitorId, secret),
      options: {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: VISITOR_SESSION_TTL_SECONDS,
      },
    },
  };
}
