import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from "vitest";
import { logError } from "./log";

let stderr: MockInstance<typeof console.error>;

beforeEach(() => {
  stderr = vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  stderr.mockRestore();
});

/** Every line written, parsed as JSON. */
function lines(): Array<Record<string, unknown>> {
  return stderr.mock.calls.map((args) => {
    expect(args).toHaveLength(1);
    return JSON.parse(String(args[0]));
  });
}

const written = () =>
  stderr.mock.calls.map((args) => String(args[0])).join("\n");

/** Shaped like drizzle-orm's DrizzleQueryError: name "Error", params in the message. */
function drizzleQueryError(cause: unknown) {
  const error = new Error(
    'Failed query: insert into "users" ("email", "password_hash") values ($1, $2)\nparams: ada@example.com,$2a$12$hashhashhash',
  );
  return Object.assign(error, { cause });
}

function pgError(code: string, message: string) {
  const error = new Error(message);
  error.name = "NeonDbError";
  return Object.assign(error, { code });
}

describe("logError", () => {
  it("writes one JSON line with the level, event, and error name", () => {
    logError("restorations.start", new TypeError("boom"));

    expect(lines()).toEqual([
      { level: "error", event: "restorations.start", errorName: "TypeError" },
    ]);
  });

  it("names the Postgres cause and its code, which is what a missing table looks like", () => {
    logError(
      "auth.login",
      drizzleQueryError(
        pgError("42P01", 'relation "rate_limits" does not exist'),
      ),
    );

    expect(lines()).toEqual([
      {
        level: "error",
        event: "auth.login",
        errorName: "Error",
        causeName: "NeonDbError",
        code: "42P01",
      },
    ]);
  });

  it("keeps a Node system error code such as ECONNREFUSED", () => {
    logError(
      "images.photo",
      Object.assign(new Error("connect ECONNREFUSED 10.0.0.1:5432"), {
        code: "ECONNREFUSED",
      }),
    );

    expect(lines()[0]).toMatchObject({ code: "ECONNREFUSED" });
  });

  it("never writes messages, stacks, query params, emails, URLs, file names, or passwords", () => {
    const secret = new Error(
      "Vercel Blob: https://abc.private.blob.vercel-storage.com/originals/x.jpg Grandma 1952.jpg ada@example.com hunter2",
    );
    logError(
      "auth.signup",
      drizzleQueryError(Object.assign(secret, { code: "23505" })),
    );

    const text = written();
    for (const leak of [
      "Failed query",
      "params",
      "ada@example.com",
      "$2a$12$",
      "blob.vercel-storage.com",
      "Grandma 1952",
      "hunter2",
      "at ", // stack frames
    ]) {
      expect(text).not.toContain(leak);
    }
    expect(lines()[0]).toMatchObject({ code: "23505" });
  });

  it("ignores codes and names that aren't plain identifiers", () => {
    const odd = Object.assign(new Error("x"), {
      code: "ada@example.com",
      name: "Bad name with spaces https://x.test",
    });

    logError("restorations.poll", odd);

    expect(lines()).toEqual([
      { level: "error", event: "restorations.poll", errorName: "Error" },
    ]);
  });

  it.each([
    ["a string", "ada@example.com failed", "string"],
    ["null", null, "null"],
    ["undefined", undefined, "undefined"],
    ["a plain object", { email: "ada@example.com" }, "object"],
  ])(
    "handles a thrown %s without writing its contents",
    (_label, thrown, name) => {
      logError("images.restoration", thrown);

      expect(lines()).toEqual([
        { level: "error", event: "images.restoration", errorName: name },
      ]);
      expect(written()).not.toContain("ada@example.com");
    },
  );
});
