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
  it("fails below 70% of lines (docs/claude/testing.md)", () => {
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

describe("Playwright e2e servers (#20)", () => {
  type Server = { url?: string; env?: Record<string, string> };
  type Project = { name?: string; testMatch?: unknown; testIgnore?: unknown };

  async function loadConfig() {
    const { default: config } = await import("../../playwright.config");
    const servers = (
      Array.isArray(config.webServer) ? config.webServer : [config.webServer]
    ) as Server[];
    return { config, servers, projects: (config.projects ?? []) as Project[] };
  }

  it("starts every server offline: PGlite, the fake store and Blob API, and the fake provider", async () => {
    const { servers } = await loadConfig();

    expect(servers.length).toBe(2);
    for (const server of servers) {
      expect(server.env).toMatchObject({
        DATABASE_DRIVER: "pglite",
        RESTORATION_PROVIDER: "fake",
        IMAGE_STORE: "fake",
        BLOB_READ_WRITE_TOKEN: expect.stringMatching(/^vercel_blob_rw_/),
      });
      expect(server.env?.NEXT_PUBLIC_VERCEL_BLOB_API_URL).toBe(
        `${server.url}/api/test/blob`,
      );
    }
  });

  it("fails first attempts on exactly one server, used only by the provider-failure spec", async () => {
    const { servers, projects } = await loadConfig();

    const failing = servers.filter(
      (s) => s.env?.FAKE_PROVIDER_FAIL_EVERY_FIRST === "1",
    );
    expect(failing).toHaveLength(1);
    expect(projects.map((p) => p.name)).toEqual([
      "mobile-375",
      "mobile-375-provider-fails",
    ]);
    expect(String(projects[1]?.testMatch)).toContain("provider-failure");
    expect(String(projects[0]?.testIgnore)).toContain("provider-failure");
  });
});

describe("Next.js config (#20)", () => {
  it("never ships the e2e-only PGlite database in production functions", async () => {
    const { default: config } = await import("../../next.config");

    expect(config.outputFileTracingExcludes?.["*"]).toContain(
      "node_modules/@electric-sql/pglite/**",
    );
  });
});

describe("Dependency audit (#44)", () => {
  const job = () => {
    const text = ci();
    const start = text.search(/^ {2}dependency-audit:\s*$/m);
    expect(start, "dependency-audit job").toBeGreaterThanOrEqual(0);
    const rest = text.slice(start + 1);
    const next = rest.search(/^ {2}[a-z][\w-]*:\s*$/m);
    return next === -1
      ? text.slice(start)
      : text.slice(start, start + 1 + next);
  };

  it("fails on moderate or worse vulnerabilities in production dependencies", () => {
    expect(job()).toContain("npm audit --omit=dev --audit-level=moderate");
  });

  it("fails on high or critical vulnerabilities in any dependency", () => {
    expect(job()).toMatch(/npm audit --audit-level=high(?! --omit)/);
  });

  it("verifies registry signatures of the installed packages", () => {
    expect(job()).toContain("npm audit signatures");
  });

  it("fails on a bad signature but only warns when a registry key can't be fetched", () => {
    expect(job()).toContain("grep -q EMISSINGSIGNATUREKEY");
    expect(job()).toContain("steps.audit.outputs.sig == '1'");
  });

  it("installs from the lockfile and can't write to the repo", () => {
    expect(job()).toContain("npm ci");
    expect(job()).not.toMatch(/contents:\s*write/);
    expect(job()).not.toContain("npm audit fix");
  });
});

describe("Dependabot (#44)", () => {
  const config = () => read(".github/dependabot.yml");

  it("updates npm packages, GitHub Actions, and the Python restorer", () => {
    for (const ecosystem of ["npm", "github-actions", "pip"]) {
      expect(config()).toContain(`package-ecosystem: ${ecosystem}`);
    }
  });

  it("caps how many update PRs are open at once", () => {
    expect(config().match(/open-pull-requests-limit: \d+/g)).toHaveLength(3);
  });

  // react-dom@19.3.1 needs react@^19.3.1 and package.json pins react exactly,
  // so a react-dom-only PR can't install (#104, #110).
  it("updates react and react-dom together in one PR", () => {
    expect(config()).toMatch(
      /^ {6}react:\n {8}patterns: \["react", "react-dom"\]$/m,
    );
  });

  // eslint-config-next 15 accepts only ESLint 7 to 9 (#107, #110).
  it("skips ESLint major updates until the Next 16 upgrade", () => {
    expect(config()).toMatch(
      /- dependency-name: eslint\n {8}update-types: \["version-update:semver-major"\]/,
    );
  });
});
