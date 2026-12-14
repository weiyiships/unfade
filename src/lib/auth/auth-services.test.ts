import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { users } from "@/lib/db/schema";
import { setupTestDb } from "@/lib/db/test-db";
import { logIn } from "./log-in";
import { DUMMY_HASH, verifyPassword } from "./password";
import { signUp } from "./sign-up";

vi.mock("./password", async (importOriginal) => {
  const original = await importOriginal<typeof import("./password")>();
  return { ...original, verifyPassword: vi.fn(original.verifyPassword) };
});

const testDb = setupTestDb();

const BCRYPT_TEST_TIMEOUT = 30_000;

beforeEach(() => {
  vi.stubEnv("SESSION_SECRET", "auth-test-secret-at-least-32-characters!");
  vi.mocked(verifyPassword).mockClear();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

let n = 0;
const freshEmail = () => `user${++n}@example.com`;

async function account(password = "correct horse") {
  const email = freshEmail();
  const result = await signUp(testDb(), { name: "Ada", email, password });
  if (!result.ok) throw new Error("signup failed");
  return { email, password, user: result.user };
}

describe("signUp", () => {
  it("creates the account with a bcrypt hash, never the password", async () => {
    const email = freshEmail();

    const result = await signUp(testDb(), {
      name: "Ada",
      email,
      password: "correct horse",
    });

    expect(result).toEqual({
      ok: true,
      user: { id: expect.any(String), name: "Ada" },
    });
    const [row] = await testDb()
      .select()
      .from(users)
      .where(eq(users.email, email));
    expect(row.passwordHash).toMatch(/^\$2[aby]\$12\$/);
    expect(row.passwordHash).not.toContain("correct horse");
  });

  it("refuses an email that's already registered", async () => {
    const { email } = await account();

    expect(
      await signUp(testDb(), { name: "Bo", email, password: "another one" }),
    ).toEqual({ ok: false, code: "email_taken" });
  });
});

// Each login test runs several real cost-12 bcrypt operations (an account's
// hash, then up to 5 compares). bcryptjs is pure JS, so under a full
// parallel `npm test` they can take over Vitest's 5-second default (#54). A
// timed-out test keeps running in the background and breaks the next one,
// so these get their own budget. BCRYPT_COST stays 12.
describe("logIn", { timeout: BCRYPT_TEST_TIMEOUT }, () => {
  it("logs in with the right password", async () => {
    const { email, password, user } = await account();

    expect(await logIn(testDb(), { email, password })).toEqual({
      ok: true,
      user,
    });
  });

  it("refuses a wrong password", async () => {
    const { email } = await account();

    expect(await logIn(testDb(), { email, password: "wrong horse" })).toEqual({
      ok: false,
      code: "invalid_credentials",
    });
  });

  it("answers an unknown email exactly like a wrong password", async () => {
    expect(
      await logIn(testDb(), { email: freshEmail(), password: "anything" }),
    ).toEqual({ ok: false, code: "invalid_credentials" });
  });

  it("still runs bcrypt for an unknown email, so timing doesn't reveal accounts", async () => {
    await logIn(testDb(), { email: freshEmail(), password: "anything" });

    expect(verifyPassword).toHaveBeenCalledWith("anything", DUMMY_HASH);
  });

  it("refuses the 6th failure in 15 minutes before checking the password", async () => {
    const { email, password } = await account();
    for (let i = 0; i < 5; i++) {
      await logIn(testDb(), { email, password: "wrong horse" });
    }
    vi.mocked(verifyPassword).mockClear();

    const result = await logIn(testDb(), { email, password });

    expect(result).toEqual({
      ok: false,
      code: "rate_limited",
      retryAfterSeconds: expect.any(Number),
    });
    expect(verifyPassword).not.toHaveBeenCalled();
  });

  it("doesn't count a successful login against the limit", async () => {
    const { email, password } = await account();
    for (let i = 0; i < 4; i++) {
      await logIn(testDb(), { email, password: "wrong horse" });
    }
    expect((await logIn(testDb(), { email, password })).ok).toBe(true);

    expect(
      await logIn(testDb(), { email, password: "wrong horse" }),
    ).toMatchObject({ code: "invalid_credentials" });
  });

  it("counts failures for unknown emails too", async () => {
    const email = freshEmail();
    for (let i = 0; i < 5; i++) {
      await logIn(testDb(), { email, password: "guess" });
    }

    expect(await logIn(testDb(), { email, password: "guess" })).toMatchObject({
      code: "rate_limited",
    });
  });
});
