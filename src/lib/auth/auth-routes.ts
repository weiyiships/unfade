import "server-only";
import { type NextRequest, NextResponse } from "next/server";
import type { z } from "zod";
import { getDb } from "@/lib/db/client";
import { loginLimitMessage } from "@/lib/domain/rate-limits";
import { logError } from "@/lib/log";
import {
  clearedUserCookie,
  type SessionCookie,
  userSessionCookie,
} from "@/lib/session/request-owner";
import { loginSchema, signupSchema } from "@/lib/validation/auth";
import { logIn } from "./log-in";
import type { PublicUser } from "./public-user";
import { signUp } from "./sign-up";

const NO_STORE = { "Cache-Control": "no-store" };

function errorResponse(
  status: number,
  code: string,
  message: string,
  headers: Record<string, string> = {},
) {
  return NextResponse.json(
    { error: { code, message } },
    { status, headers: { ...NO_STORE, ...headers } },
  );
}

const internalError = () =>
  errorResponse(500, "internal_error", "Something went wrong");

function withCookie<T extends NextResponse>(
  response: T,
  cookie: SessionCookie,
): T {
  response.cookies.set(cookie.name, cookie.value, cookie.options);
  return response;
}

async function loggedIn(user: PublicUser, status: number) {
  const response = NextResponse.json({ user }, { status, headers: NO_STORE });
  return withCookie(response, await userSessionCookie(user.id));
}

type Parsed<T> = { ok: true; data: T } | { ok: false; response: NextResponse };

/**
 * JSON bodies only. A cross-site form can POST text/plain or urlencoded
 * without a CORS preflight, but not application/json, so this blocks login
 * CSRF (logging a victim into an attacker's account).
 */
async function parseJsonBody<S extends z.ZodType>(
  request: NextRequest,
  schema: S,
): Promise<Parsed<z.output<S>>> {
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.split(";")[0].trim().toLowerCase() !== "application/json") {
    return {
      ok: false,
      response: errorResponse(
        415,
        "unsupported_media_type",
        "Send the form as JSON",
      ),
    };
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = undefined;
  }
  const parsed = schema.safeParse(body);
  if (parsed.success) return { ok: true, data: parsed.data };
  const message = parsed.error.issues[0]?.message ?? "Invalid request";
  return {
    ok: false,
    response: errorResponse(400, "invalid_request", message),
  };
}

/** `POST /api/auth/signup` (FR-7). */
export async function postSignup(request: NextRequest): Promise<Response> {
  const parsed = await parseJsonBody(request, signupSchema);
  if (!parsed.ok) return parsed.response;
  try {
    const result = await signUp(getDb(), parsed.data);
    if (!result.ok) {
      return errorResponse(
        409,
        "email_taken",
        "An account with this email already exists",
      );
    }
    return await loggedIn(result.user, 201);
  } catch (error) {
    logError("auth.signup", error);
    return internalError();
  }
}

/** `POST /api/auth/login` (FR-7, rate-limited per #19). */
export async function postLogin(request: NextRequest): Promise<Response> {
  const parsed = await parseJsonBody(request, loginSchema);
  if (!parsed.ok) return parsed.response;
  try {
    const result = await logIn(getDb(), parsed.data);
    if (result.ok) return await loggedIn(result.user, 200);
    if (result.code === "rate_limited") {
      return errorResponse(
        429,
        "rate_limited",
        loginLimitMessage(result.retryAfterSeconds),
        { "Retry-After": String(result.retryAfterSeconds) },
      );
    }
    return errorResponse(
      401,
      "invalid_credentials",
      "Invalid email or password",
    );
  } catch (error) {
    logError("auth.login", error);
    return internalError();
  }
}

/** `POST /api/auth/logout`: clears only the login cookie. */
export function postLogout(): Response {
  return withCookie(
    new NextResponse(null, { status: 204, headers: NO_STORE }),
    clearedUserCookie(),
  );
}
