import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as logout } from "@/app/api/auth/logout/route";
import { POST as signup } from "@/app/api/auth/signup/route";
import { setupTestDb } from "@/lib/db/test-db";
import { loginLimitMessage } from "@/lib/domain/rate-limits";
import {
  getRequestOwner,
  USER_COOKIE,
  VISITOR_COOKIE,
} from "@/lib/session/request-owner";

const testDb = setupTestDb();

const BCRYPT_TEST_TIMEOUT = 30_000;

vi.mock("@/lib/db/client", () => ({ getDb: () => testDb() }));

beforeEach(() => {
  vi.stubEnv("SESSION_SECRET", "auth-route-secret-at-least-32-characters");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

let n = 0;
const freshEmail = () => `route${++n}@example.com`;

function request(
  url: string,
  body: unknown,
  headers: Record<string, string> = { "content-type": "application/json" },
) {
  return new NextRequest(`http://localhost${url}`, {
    method: "POST",
    headers,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const signUpAs = (body: unknown) => signup(request("/api/auth/signup", body));
const logInAs = (body: unknown) => login(request("/api/auth/login", body));

/** The Set-Cookie line for `name`, or undefined. */
const setCookie = (response: Response, name: string) =>
  response.headers.getSetCookie().find((line) => line.startsWith(`${name}=`));

/** A request carrying the session cookie a response set. */
function withCookieFrom(response: Response) {
  const line = setCookie(response, USER_COOKIE) ?? "";
  return new NextRequest("http://localhost/", {
    headers: { cookie: line.split(";")[0] },
  });
}

describe("POST /api/auth/signup", () => {
  it("creates the account and logs in with a 7-day httpOnly cookie", async () => {
    const email = freshEmail();
    const response = await signUpAs({
      name: "Ada",
      email,
      password: "correct horse",
    });

    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({
      user: { id: expect.any(String), name: "Ada" },
    });
    for (const secret of ["correct horse", email, "$2"]) {
      expect(text).not.toContain(secret);
    }

    const cookie = setCookie(response, USER_COOKIE) ?? "";
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=lax/i);
    expect(cookie).toMatch(/Path=\//);
    expect(cookie).toMatch(/Max-Age=604800/);
    expect(await getRequestOwner(withCookieFrom(response))).toEqual({
      kind: "user",
      userId: JSON.parse(text).user.id,
    });
  });

  it("returns 409 for an email that's already registered, ignoring case", async () => {
    const email = freshEmail();
    await signUpAs({ name: "Ada", email, password: "correct horse" });

    const response = await signUpAs({
      name: "Bo",
      email: email.toUpperCase(),
      password: "another one",
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: {
        code: "email_taken",
        message: "An account with this email already exists",
      },
    });
    expect(setCookie(response, USER_COOKIE)).toBeUndefined();
  });

  it("returns 400 with the field's message", async () => {
    const response = await signUpAs({
      name: "Ada",
      email: freshEmail(),
      password: "short",
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: {
        code: "invalid_request",
        message: "Password must be at least 8 characters",
      },
    });
  });

  it("returns 400 for malformed JSON", async () => {
    expect((await signUpAs("{")).status).toBe(400);
  });
});

// Each login test runs several real cost-12 bcrypt operations (an account's
// hash, then up to 5 compares). bcryptjs is pure JS, so under a full
// parallel `npm test` they can take over Vitest's 5-second default (#54). A
// timed-out test keeps running in the background and breaks the next one,
// so these get their own budget. BCRYPT_COST stays 12.
describe("POST /api/auth/login", { timeout: BCRYPT_TEST_TIMEOUT }, () => {
  async function account() {
    const email = freshEmail();
    await signUpAs({ name: "Ada", email, password: "correct horse" });
    return email;
  }

  it("logs in and sets the session cookie", async () => {
    const email = await account();

    const response = await logInAs({ email, password: "correct horse" });

    expect(response.status).toBe(200);
    expect((await response.json()).user.name).toBe("Ada");
    expect(await getRequestOwner(withCookieFrom(response))).toMatchObject({
      kind: "user",
    });
  });

  it("gives a wrong password and an unknown email the same generic 401", async () => {
    const email = await account();

    const responses = [
      await logInAs({ email, password: "wrong horse" }),
      await logInAs({ email: freshEmail(), password: "wrong horse" }),
    ];

    for (const response of responses) {
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({
        error: {
          code: "invalid_credentials",
          message: "Invalid email or password",
        },
      });
      expect(setCookie(response, USER_COOKIE)).toBeUndefined();
    }
  });

  it("returns 429 with Retry-After after 5 failures in 15 minutes", async () => {
    const email = await account();
    for (let i = 0; i < 5; i++) {
      await logInAs({ email, password: "wrong horse" });
    }

    const response = await logInAs({ email, password: "correct horse" });

    expect(response.status).toBe(429);
    const retryAfter = Number(response.headers.get("retry-after"));
    expect(retryAfter).toBeGreaterThan(0);
    expect(await response.json()).toEqual({
      error: { code: "rate_limited", message: loginLimitMessage(retryAfter) },
    });
  });
});

describe("JSON only, against login CSRF", () => {
  it.each([
    ["signup", signup, "/api/auth/signup"],
    ["login", login, "/api/auth/login"],
  ] as const)(
    "%s refuses a non-JSON body with 415",
    async (_, handler, url) => {
      const body = JSON.stringify({
        name: "Ada",
        email: freshEmail(),
        password: "correct horse",
      });

      for (const contentType of [
        "text/plain",
        "application/x-www-form-urlencoded",
      ]) {
        const response = await handler(
          request(url, body, { "content-type": contentType }),
        );
        expect(response.status).toBe(415);
        expect(setCookie(response, USER_COOKIE)).toBeUndefined();
      }
    },
  );
});

describe("logging 500s (#45)", () => {
  it.each([
    [
      "signup",
      "auth.signup",
      (email: string) =>
        signUpAs({ name: "Ada", email, password: "correct horse" }),
    ],
    [
      "login",
      "auth.login",
      (email: string) => logInAs({ email, password: "correct horse" }),
    ],
  ] as const)(
    "answers a %s fault with a generic 500 and logs it once without the email or password",
    async (_label, event, call) => {
      const email = freshEmail();
      // A misconfigured server: signing the cookie and keying the rate limit
      // both need SESSION_SECRET, so they throw.
      vi.stubEnv("SESSION_SECRET", "");
      const stderr = vi.spyOn(console, "error").mockImplementation(() => {});

      const response = await call(email);

      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({
        error: { code: "internal_error", message: "Something went wrong" },
      });
      expect(stderr).toHaveBeenCalledTimes(1);
      const line = String(stderr.mock.calls[0][0]);
      expect(JSON.parse(line)).toMatchObject({ level: "error", event });
      expect(line).not.toContain(email);
      expect(line).not.toContain("correct horse");
      stderr.mockRestore();
    },
  );
});

describe("POST /api/auth/logout", () => {
  it("clears the session cookie and leaves the visitor cookie alone", async () => {
    // The handler reads no cookies: it only sends the expired login cookie.
    const response = logout();

    expect(response.status).toBe(204);
    const cookie = setCookie(response, USER_COOKIE) ?? "";
    expect(cookie).toMatch(/^unfade_session=;/);
    expect(cookie).toMatch(/Max-Age=0/);
    expect(cookie).toMatch(/Path=\//);
    expect(setCookie(response, VISITOR_COOKIE)).toBeUndefined();
  });
});
