import { afterEach, describe, expect, it } from "vitest";
import { users } from "./schema";
import {
  assertTestDriverAllowed,
  databaseDriver,
  startTestDatabase,
  stopTestDatabase,
  testDatabase,
} from "./test-driver";

afterEach(async () => {
  await stopTestDatabase();
});

describe("databaseDriver", () => {
  it("defaults to neon", () => {
    expect(databaseDriver({})).toBe("neon");
  });

  it.each(["neon", "pglite"] as const)("accepts %s", (driver) => {
    expect(databaseDriver({ DATABASE_DRIVER: driver })).toBe(driver);
  });

  it("rejects anything else", () => {
    expect(() => databaseDriver({ DATABASE_DRIVER: "sqlite" })).toThrow(
      "DATABASE_DRIVER must be one of neon, pglite",
    );
  });
});

describe("assertTestDriverAllowed", () => {
  it("allows the dev server and tests", () => {
    expect(() =>
      assertTestDriverAllowed({ NODE_ENV: "development" }),
    ).not.toThrow();
    expect(() => assertTestDriverAllowed({ NODE_ENV: "test" })).not.toThrow();
  });

  it.each([
    ["a production build", { NODE_ENV: "production" }],
    ["any Vercel deployment", { NODE_ENV: "development", VERCEL: "1" }],
  ])("refuses %s", (_, env) => {
    expect(() => assertTestDriverAllowed(env)).toThrow(
      "DATABASE_DRIVER=pglite is for local and CI tests only",
    );
  });
});

// Starting PGlite and running every migration takes seconds under load, so
// these get the same room as setupTestDb()'s hooks. Started once per test, to
// keep the CPU free for the rest of the suite.
describe("the test database", { timeout: 30_000 }, () => {
  it("is in-memory Postgres with every migration applied, one instance per process", async () => {
    const first = await startTestDatabase();
    const second = await startTestDatabase();

    expect(second).toBe(first);
    expect(testDatabase()).toBe(first);
    const [user] = await first
      .insert(users)
      .values({ name: "Ada", email: "ada@example.com", passwordHash: "hash" })
      .returning();
    expect(user.email).toBe("ada@example.com");
  });

  it("throws if read before it's started, instead of falling back to Neon", () => {
    expect(() => testDatabase()).toThrow("The test database isn't started");
  });

  it("refuses to start in production", async () => {
    await expect(startTestDatabase({ NODE_ENV: "production" })).rejects.toThrow(
      "DATABASE_DRIVER=pglite is for local and CI tests only",
    );
  });
});
