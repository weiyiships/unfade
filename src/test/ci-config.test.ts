import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Guards the test harness and CI setup (#4), so neither the coverage gate nor
// the e2e job can be dropped without a failing test.

const ROOT = join(__dirname, "..", "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

const scripts = (
  JSON.parse(read("package.json")) as { scripts: Record<string, string> }
).scripts;
const ci = () => read(".github/workflows/ci.yml");

describe("npm scripts", () => {
  it("runs unit tests with coverage, so the 70% threshold applies", () => {
    expect(scripts["test:coverage"]).toBe("vitest run --coverage");
  });

  it("runs the Playwright e2e suite", () => {
    expect(scripts["test:e2e"]).toBe("playwright test");
  });
});

describe("Vitest coverage", () => {
  it("fails below 70% of lines (CLAUDE.md testing strategy)", () => {
    expect(read("vitest.config.ts")).toMatch(
      /thresholds:\s*{\s*lines:\s*70\s*}/,
    );
  });
});

describe("Playwright config", () => {
  const config = () => read("playwright.config.ts");

  it("exists", () => {
    expect(existsSync(join(ROOT, "playwright.config.ts"))).toBe(true);
  });

  it("tests at the 375px mobile width", () => {
    expect(config()).toMatch(/width:\s*375/);
  });

  it("runs against the dev server with the fake provider and image store", () => {
    expect(config()).toContain("npm run dev");
    expect(config()).toMatch(/RESTORATION_PROVIDER:\s*"fake"/);
    expect(config()).toMatch(/IMAGE_STORE:\s*"fake"/);
  });
});

describe("GitHub Actions CI", () => {
  it("runs lint, format, typecheck, and unit tests with coverage", () => {
    for (const step of [
      "npm run lint",
      "npm run format:check",
      "npm run typecheck",
      "npm run test:coverage",
    ]) {
      expect(ci()).toContain(`run: ${step}`);
    }
  });

  it("runs the e2e suite in its own job with Chromium installed", () => {
    expect(ci()).toMatch(/^ {2}e2e:/m);
    expect(ci()).toContain("npx playwright install --with-deps chromium");
    expect(ci()).toContain("run: npm run test:e2e");
  });

  it("runs on every pull request", () => {
    expect(ci()).toMatch(/^on:\s*\n\s+pull_request:/m);
  });
});
