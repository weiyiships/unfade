import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Deployment guardrails for Vercel (#6). These read the repo, not the app.

const ROOT = join(__dirname, "..", "..");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx|js|jsx|mjs)$/.test(entry.name) ? [path] : [];
  });
}

function git(...args: string[]): string {
  return execFileSync("git", args, { cwd: ROOT, encoding: "utf8" });
}

describe("Vercel runtime", () => {
  it('no route or page opts into runtime = "edge"', () => {
    const edge = /export\s+const\s+runtime\s*=\s*["'`]edge["'`]/;
    const offenders = [
      ...sourceFiles(join(ROOT, "src")),
      join(ROOT, "next.config.ts"),
    ]
      .filter((file) => !file.endsWith("deploy-config.test.ts"))
      .filter((file) => edge.test(readFileSync(file, "utf8")))
      .map((file) => relative(ROOT, file));
    expect(offenders).toEqual([]);
  });
});

describe("secrets", () => {
  it("commits no .env file except .env.example", () => {
    const envFiles = git("ls-files")
      .split("\n")
      .filter((path) => /(^|\/)\.env/.test(path));
    expect(envFiles).toEqual([".env.example"]);
  });

  it.each([".env", ".env.local", ".env.production", ".env.preview.local"])(
    "git ignores %s",
    (file) => {
      // check-ignore exits non-zero (and execFileSync throws) if not ignored.
      expect(git("check-ignore", "--no-index", file).trim()).toBe(file);
    },
  );
});

describe(".env.example", () => {
  // Every variable the deployed app reads. Each must be set in Vercel for
  // Production and Preview (docs/deployment.md), so .env.example lists it.
  const DEPLOY_ENV_VARS = [
    "DATABASE_URL",
    "RESTORATION_PROVIDER",
    "REPLICATE_API_TOKEN",
    "SELFHOSTED_RESTORER_URL",
    "SELFHOSTED_RESTORER_TOKEN",
    "SESSION_SECRET",
    "IMAGE_STORE",
    "BLOB_READ_WRITE_TOKEN",
    "CRON_SECRET",
  ];
  const example = readFileSync(join(ROOT, ".env.example"), "utf8");

  it.each(DEPLOY_ENV_VARS)("lists %s", (name) => {
    expect(example).toMatch(new RegExp(`^${name}=`, "m"));
  });

  it("holds no values, only empty placeholders or safe defaults", () => {
    const assignments = example
      .split("\n")
      .filter((line) => /^[A-Z0-9_]+=/.test(line));
    for (const line of assignments) {
      const [name, value] = line.split("=", 2);
      if (name === "RESTORATION_PROVIDER") {
        expect(["", "fake", "replicate", "gemini", "selfhosted"]).toContain(
          value,
        );
      } else {
        expect(value, name).toBe("");
      }
    }
  });
});

describe("vercel.json crons (#18)", () => {
  const config = JSON.parse(
    readFileSync(join(ROOT, "vercel.json"), "utf8"),
  ) as { crons?: { path: string; schedule: string }[] };

  it("runs the visitor cleanup route", () => {
    expect(config.crons?.map((c) => c.path)).toContain(
      "/api/cron/cleanup-visitors",
    );
  });

  it("schedules every cron at most once a day, which the Hobby plan requires", () => {
    // Fixed minute and hour, every day: "M H * * *". Anything more frequent
    // fails the deployment on Hobby.
    for (const cron of config.crons ?? []) {
      expect(cron.schedule, cron.path).toMatch(
        /^([0-5]?\d) ([01]?\d|2[0-3]) \* \* \*$/,
      );
    }
  });

  it("points every cron at a route that exists", () => {
    for (const cron of config.crons ?? []) {
      const route = join(ROOT, "src", "app", cron.path, "route.ts");
      expect(() => readFileSync(route), cron.path).not.toThrow();
    }
  });
});
