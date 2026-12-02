import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolveDrizzleDatabaseUrl } from "./drizzle-env";

const LOCAL_URL = "postgresql://local:secret@localhost:5432/unfade";
const SHELL_URL = "postgresql://ci:secret@db.example.com:5432/unfade";
const DOTENV_URL = "postgresql://stale:secret@localhost:5432/old";
const MISSING =
  "DATABASE_URL is not set. Run `vercel env pull` or copy .env.example to .env.local.";
const NOT_POSTGRES = "DATABASE_URL must be a postgres:// or postgresql:// URL.";

const argvFor = (command: string) => ["node", "drizzle-kit", command];

describe("resolveDrizzleDatabaseUrl", () => {
  let cwd: string;

  beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), "unfade-drizzle-env-"));
  });

  afterEach(() => {
    rmSync(cwd, { recursive: true, force: true });
  });

  const writeEnvLocal = (content: string) =>
    writeFileSync(join(cwd, ".env.local"), content);
  const writeDotEnv = (content: string) =>
    writeFileSync(join(cwd, ".env"), content);

  it("reads DATABASE_URL from .env.local for db:migrate", () => {
    writeEnvLocal(`DATABASE_URL=${LOCAL_URL}\n`);

    expect(
      resolveDrizzleDatabaseUrl({ cwd, env: {}, argv: argvFor("migrate") }),
    ).toBe(LOCAL_URL);
  });

  it("prefers the real environment over .env.local (CI, Vercel)", () => {
    writeEnvLocal(`DATABASE_URL=${LOCAL_URL}\n`);

    expect(
      resolveDrizzleDatabaseUrl({
        cwd,
        env: { DATABASE_URL: SHELL_URL },
        argv: argvFor("migrate"),
      }),
    ).toBe(SHELL_URL);
  });

  // drizzle-kit loads `.env` into process.env (without override) before the
  // config runs, so a `.env` value arrives looking like a real env var.
  it("prefers .env.local over .env, as Next.js does", () => {
    writeDotEnv(`DATABASE_URL=${DOTENV_URL}\n`);
    writeEnvLocal(`DATABASE_URL=${LOCAL_URL}\n`);

    expect(
      resolveDrizzleDatabaseUrl({
        cwd,
        env: { DATABASE_URL: DOTENV_URL },
        argv: argvFor("migrate"),
      }),
    ).toBe(LOCAL_URL);
  });

  it("prefers the real environment over both .env.local and .env", () => {
    writeDotEnv(`DATABASE_URL=${DOTENV_URL}\n`);
    writeEnvLocal(`DATABASE_URL=${LOCAL_URL}\n`);

    expect(
      resolveDrizzleDatabaseUrl({
        cwd,
        env: { DATABASE_URL: SHELL_URL },
        argv: argvFor("migrate"),
      }),
    ).toBe(SHELL_URL);
  });

  it("still uses .env when .env.local has no DATABASE_URL", () => {
    writeDotEnv(`DATABASE_URL=${DOTENV_URL}\n`);

    expect(
      resolveDrizzleDatabaseUrl({
        cwd,
        env: { DATABASE_URL: DOTENV_URL },
        argv: argvFor("migrate"),
      }),
    ).toBe(DOTENV_URL);
  });

  it.each(["migrate", "push", "pull", "introspect", "studio"])(
    "explains how to fix a missing DATABASE_URL for %s",
    (command) => {
      expect(() =>
        resolveDrizzleDatabaseUrl({ cwd, env: {}, argv: argvFor(command) }),
      ).toThrow(MISSING);
    },
  );

  it("rejects a non-Postgres DATABASE_URL for migrate", () => {
    writeEnvLocal("DATABASE_URL=mysql://user:hunter2@localhost/unfade\n");

    expect(() =>
      resolveDrizzleDatabaseUrl({ cwd, env: {}, argv: argvFor("migrate") }),
    ).toThrow(NOT_POSTGRES);
  });

  it.each(["check", "generate"])(
    "does not require DATABASE_URL for %s (CI has none)",
    (command) => {
      expect(
        resolveDrizzleDatabaseUrl({ cwd, env: {}, argv: argvFor(command) }),
      ).toBe("");
    },
  );
});
