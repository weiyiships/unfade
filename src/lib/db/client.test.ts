import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { createDb, getDb, parseDbEnv } from "./client";
import { startTestDatabase, stopTestDatabase } from "./test-driver";

const NEON_URL =
  "postgresql://unfade:secret@ep-quiet-sun-123456.us-east-2.aws.neon.tech/unfade?sslmode=require";

describe("parseDbEnv", () => {
  it("returns the Postgres connection string", () => {
    expect(parseDbEnv({ DATABASE_URL: NEON_URL })).toEqual({
      databaseUrl: NEON_URL,
    });
  });

  it("accepts the postgres:// scheme", () => {
    const url = "postgres://localhost:5432/unfade";
    expect(parseDbEnv({ DATABASE_URL: url }).databaseUrl).toBe(url);
  });

  it.each([undefined, ""])(
    "explains how to fix a missing DATABASE_URL (%j)",
    (value) => {
      expect(() => parseDbEnv({ DATABASE_URL: value })).toThrow(
        "DATABASE_URL is not set. Run `vercel env pull` or copy .env.example to .env.local.",
      );
    },
  );

  it("rejects a connection string that is not Postgres", () => {
    expect(() =>
      parseDbEnv({ DATABASE_URL: "mysql://localhost:3306/unfade" }),
    ).toThrow("DATABASE_URL must be a postgres:// or postgresql:// URL.");
  });

  it("does not leak the connection string in errors", () => {
    expect(() =>
      parseDbEnv({ DATABASE_URL: "mysql://user:hunter2@host/db" }),
    ).toThrow(
      expect.objectContaining({
        message: expect.not.stringContaining("hunter2"),
      }),
    );
  });
});

describe("createDb", () => {
  it("builds a Drizzle client with the schema without connecting", () => {
    const db = createDb(NEON_URL);

    expect(typeof db.select).toBe("function");
    expect(db.query.users).toBeDefined();
    expect(db.query.photos).toBeDefined();
    expect(db.query.restorations).toBeDefined();
  });
});

describe("getDb", { timeout: 30_000 }, () => {
  // One PGlite for both tests: starting it runs every migration.
  beforeAll(() => startTestDatabase(), 30_000);
  afterAll(() => stopTestDatabase());
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns the in-memory test database when DATABASE_DRIVER=pglite", async () => {
    vi.stubEnv("DATABASE_DRIVER", "pglite");

    expect(getDb()).toBe(await startTestDatabase());
  });

  it("refuses the test database on Vercel, even if it was started", () => {
    vi.stubEnv("DATABASE_DRIVER", "pglite");
    vi.stubEnv("VERCEL", "1");

    expect(() => getDb()).toThrow(
      "DATABASE_DRIVER=pglite is for local and CI tests only",
    );
  });
});
