import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Pins the Gitleaks secret scan (#102): a versioned pre-commit hook that scans
// staged changes, and a CI job that scans the PR's commits with a pinned,
// checksum-verified release binary. The hook itself is exercised by
// .githooks/tests/pre-commit.test.sh, which CI runs too.

const ROOT = join(__dirname, "..", "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

const GITLEAKS_VERSION = "8.30.1";
// sha256 of gitleaks_8.30.1_linux_x64.tar.gz, from the release's
// gitleaks_8.30.1_checksums.txt and checked against a local download.
const LINUX_X64_SHA256 =
  "551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb";

describe("pre-commit hook", () => {
  const hook = () => read(".githooks/pre-commit");

  it("is versioned and executable", () => {
    const path = join(ROOT, ".githooks/pre-commit");
    expect(existsSync(path)).toBe(true);
    expect(statSync(path).mode & 0o111).not.toBe(0);
  });

  it("scans only staged changes, with the project config, redacted", () => {
    expect(hook()).toMatch(/git --pre-commit --staged/);
    expect(hook()).toContain("--redact");
    expect(hook()).toContain("--config");
    expect(hook()).toContain(".gitleaks.toml");
  });

  it("blocks the commit when gitleaks is missing instead of skipping", () => {
    expect(hook()).toMatch(/command -v "\$gitleaks"/);
    expect(hook()).toMatch(/brew install gitleaks/);
  });

  it("is installed per clone with core.hooksPath, which every worktree shares", () => {
    const scripts = (
      JSON.parse(read("package.json")) as { scripts: Record<string, string> }
    ).scripts;
    expect(scripts["hooks:install"]).toBe(
      "git config core.hooksPath .githooks",
    );
  });
});

describe("Gitleaks config", () => {
  it("extends the default rules", () => {
    expect(read(".gitleaks.toml")).toMatch(
      /\[extend\]\s*\n\s*useDefault\s*=\s*true/,
    );
  });
});

describe("secret-scan workflow", () => {
  const workflow = () => read(".github/workflows/secret-scan.yml");

  it("runs on pull requests and on main", () => {
    expect(workflow()).toMatch(/^on:\s*\n\s+pull_request:/m);
    expect(workflow()).toMatch(/push:\s*\n\s+branches: \[main\]/);
  });

  it("has read-only permissions", () => {
    expect(workflow()).toMatch(/^permissions:\s*\n\s+contents: read\s*\n/m);
    expect(workflow()).not.toMatch(/: write/);
  });

  it("downloads a pinned release and verifies its checksum before use", () => {
    const text = workflow();
    expect(text).toContain(`GITLEAKS_VERSION: "${GITLEAKS_VERSION}"`);
    expect(text).toContain(`GITLEAKS_SHA256: "${LINUX_X64_SHA256}"`);
    expect(text).toContain("sha256sum --check --strict");
    expect(text.indexOf("sha256sum --check")).toBeLessThan(
      text.indexOf("tar -xzf"),
    );
    expect(text).not.toMatch(/gitleaks\/gitleaks-action/);
  });

  it("pins every action by commit SHA and keeps no git credentials", () => {
    for (const [, ref] of workflow().matchAll(/^\s+- uses: [^@]+@(\S+)/gm)) {
      expect(ref).toMatch(/^[0-9a-f]{40}$/);
    }
    expect(workflow()).toContain("persist-credentials: false");
    expect(workflow()).toContain("fetch-depth: 0");
  });

  it("scans the PR's commits, redacted, with the project config", () => {
    const text = workflow();
    expect(text).toMatch(/--log-opts="?\$\{?RANGE/);
    expect(text).toContain("--redact");
    expect(text).toContain("--config .gitleaks.toml");
  });

  it("runs the hook tests against the same binary", () => {
    expect(workflow()).toContain("bash .githooks/tests/pre-commit.test.sh");
  });
});
