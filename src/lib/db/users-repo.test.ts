import { describe, expect, it } from "vitest";
import { setupTestDb } from "./test-db";
import { EmailTakenError, findUserByEmail, insertUser } from "./users";

const testDb = setupTestDb();

const input = (email: string) => ({
  name: "Ada",
  email,
  passwordHash: "$2b$12$hash",
});

describe("insertUser", () => {
  it("creates a user and returns it", async () => {
    const user = await insertUser(testDb(), input("ada@example.com"));

    expect(user).toMatchObject({ name: "Ada", email: "ada@example.com" });
  });

  it("throws EmailTakenError for an email that differs only in case", async () => {
    await insertUser(testDb(), input("grace@example.com"));

    await expect(
      insertUser(testDb(), input("Grace@Example.com")),
    ).rejects.toBeInstanceOf(EmailTakenError);
  });

  it("lets only one of two simultaneous signups have an email", async () => {
    const results = await Promise.allSettled([
      insertUser(testDb(), input("race@example.com")),
      insertUser(testDb(), input("race@example.com")),
    ]);

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected");
    expect(rejected?.status === "rejected" && rejected.reason).toBeInstanceOf(
      EmailTakenError,
    );
  });

  it("doesn't put the email in the error message", async () => {
    await insertUser(testDb(), input("private@example.com"));

    const error = await insertUser(
      testDb(),
      input("private@example.com"),
    ).catch((e: unknown) => e);
    expect(String(error)).not.toContain("private@example.com");
  });
});

describe("findUserByEmail", () => {
  it("finds a user ignoring case", async () => {
    const user = await insertUser(testDb(), input("Mixed@Example.com"));

    expect(await findUserByEmail(testDb(), "mixed@example.com")).toEqual(user);
  });

  it("returns null for an unknown email", async () => {
    expect(await findUserByEmail(testDb(), "nobody@example.com")).toBeNull();
  });
});
