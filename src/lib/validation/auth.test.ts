import { describe, expect, it } from "vitest";
import {
  loginSchema,
  PASSWORD_MAX_BYTES,
  PASSWORD_MIN_LENGTH,
  signupSchema,
} from "./auth";

const valid = {
  name: "Ada Lovelace",
  email: "ada@example.com",
  password: "correct horse",
};

const messages = (result: {
  success: boolean;
  error?: { issues: { message: string }[] };
}) => result.error?.issues.map((issue) => issue.message) ?? [];

describe("signupSchema (FR-7)", () => {
  it("accepts a name, email, and password", () => {
    expect(signupSchema.parse(valid)).toEqual(valid);
  });

  it("trims the name and email and lowercases the email", () => {
    expect(
      signupSchema.parse({
        ...valid,
        name: "  Ada  ",
        email: "  Ada@Example.COM ",
      }),
    ).toMatchObject({ name: "Ada", email: "ada@example.com" });
  });

  it("keeps the password exactly as typed", () => {
    expect(
      signupSchema.parse({ ...valid, password: "  spaced out  " }).password,
    ).toBe("  spaced out  ");
  });

  it.each([
    ["an empty name", { name: "   " }, "Enter your name"],
    [
      "a very long name",
      { name: "a".repeat(101) },
      "Name must be 100 characters or fewer",
    ],
    ["an invalid email", { email: "ada@" }, "Enter a valid email address"],
    [
      "a short password",
      { password: "1234567" },
      "Password must be at least 8 characters",
    ],
  ])("rejects %s", (_, override, message) => {
    expect(
      messages(signupSchema.safeParse({ ...valid, ...override })),
    ).toContain(message);
  });

  it("requires at least 8 characters", () => {
    expect(PASSWORD_MIN_LENGTH).toBe(8);
    expect(
      signupSchema.safeParse({ ...valid, password: "12345678" }).success,
    ).toBe(true);
  });

  it("rejects a password longer than 72 bytes, which bcrypt would truncate", () => {
    expect(PASSWORD_MAX_BYTES).toBe(72);
    expect(
      signupSchema.safeParse({ ...valid, password: "a".repeat(72) }).success,
    ).toBe(true);
    expect(
      messages(signupSchema.safeParse({ ...valid, password: "a".repeat(73) })),
    ).toContain("Password must be 72 bytes or fewer");
    // 19 four-byte emoji are 19 characters but 76 bytes.
    expect(
      signupSchema.safeParse({ ...valid, password: "😀".repeat(19) }).success,
    ).toBe(false);
  });

  it("rejects unknown fields", () => {
    expect(signupSchema.safeParse({ ...valid, isAdmin: true }).success).toBe(
      false,
    );
  });
});

describe("loginSchema", () => {
  it("normalizes the email like signup does", () => {
    expect(
      loginSchema.parse({ email: " Ada@Example.com ", password: "x" }),
    ).toEqual({ email: "ada@example.com", password: "x" });
  });

  it("doesn't apply signup's password rules, so login stays generic", () => {
    expect(
      loginSchema.safeParse({ email: "ada@example.com", password: "short" })
        .success,
    ).toBe(true);
  });

  it("rejects an empty password or a missing email", () => {
    expect(
      loginSchema.safeParse({ email: "ada@example.com", password: "" }).success,
    ).toBe(false);
    expect(loginSchema.safeParse({ password: "x" }).success).toBe(false);
  });
});
