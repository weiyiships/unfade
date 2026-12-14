import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Guards the automatic C.L.E.A.R. review (#44): the AI reviewer stays
// read-only, the publisher can only comment, and the evidence record is
// produced from data, not from what the model claims.

const ROOT = join(__dirname, "..", "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const workflow = () => read(".github/workflows/claude-review.yml");

/** The text of one top-level job in the workflow. */
function job(name: string): string {
  const text = workflow();
  const start = text.search(new RegExp(`^ {2}${name}:\\s*$`, "m"));
  expect(start, `job ${name}`).toBeGreaterThanOrEqual(0);
  const rest = text.slice(start + 1);
  const next = rest.search(/^ {2}[a-z][\w-]*:\s*$/m);
  return next === -1 ? text.slice(start) : text.slice(start, start + 1 + next);
}

/** Comma-separated tool list assigned to a shell variable (allowed/denied). */
function toolList(name: "allowed" | "denied"): string[] {
  const parts = [
    ...job("review").matchAll(new RegExp(`${name}\\+?="([^"]*)"`, "g")),
  ];
  return parts
    .map((m) => m[1] ?? "")
    .join(",")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

describe("claude-review workflow triggers", () => {
  it("runs when a PR is opened, updated, reopened, or marked ready for review", () => {
    expect(workflow()).toMatch(
      /pull_request:\s*\n\s+types:\s*\[opened, synchronize, ready_for_review, reopened\]/,
    );
  });

  it("skips draft PRs and PRs from forks", () => {
    const review = job("review");
    expect(review).toContain("github.event.pull_request.draft == false");
    expect(review).toContain(
      "github.event.pull_request.head.repo.full_name == github.repository",
    );
  });

  it("can be re-run on a PR by number for verification", () => {
    expect(workflow()).toMatch(/workflow_dispatch:\s*\n\s+inputs:\s*\n\s+pr:/);
  });
});

describe("review job (runs Claude)", () => {
  it("has no write permission at all", () => {
    expect(job("review")).not.toMatch(/:\s*write\b/);
  });

  it("runs the repo's code-reviewer agent headless with every safety flag", () => {
    const review = job("review");
    for (const flag of [
      "--agent code-reviewer",
      "--permission-mode dontAsk",
      "--strict-mcp-config",
      "--json-schema",
      "--max-turns",
      "--max-budget-usd",
    ]) {
      expect(review).toContain(flag);
    }
  });

  it("reviews with the base branch's rules and without the project allow list", () => {
    const review = job("review");
    expect(review).toContain(
      "for path in .claude .github/claude-review CLAUDE.md docs/PRD.md docs/claude; do",
    );
    expect(review).toContain('git checkout "$BASE" -- "$path"');
    expect(review).toContain("rm -f .claude/settings.json");
  });

  it("allows only read tools", () => {
    const allowed = toolList("allowed");
    expect(allowed).toEqual(
      expect.arrayContaining(["Read", "Grep", "Glob", "StructuredOutput"]),
    );
    for (const tool of allowed) {
      expect(tool).not.toMatch(
        /^(Edit|Write|NotebookEdit|Agent)$|gh pr (comment|merge|review|close|edit)|--method|push|commit|npm/,
      );
    }
  });

  it("denies every write path explicitly", () => {
    expect(toolList("denied")).toEqual(
      expect.arrayContaining([
        "Edit",
        "Write",
        "NotebookEdit",
        "Agent",
        "Bash(gh pr comment:*)",
        "Bash(gh pr review:*)",
        "Bash(gh pr merge:*)",
        "Bash(git push:*)",
        "Bash(git commit:*)",
        "Bash(npm:*)",
      ]),
    );
  });
});

describe("publish job (posts the comment)", () => {
  it("can only write PR comments", () => {
    const publish = job("publish");
    expect(publish.match(/:\s*write\b/g)).toHaveLength(1);
    expect(publish).toMatch(/pull-requests:\s*write/);
  });

  it("never runs Claude or sees the API key", () => {
    const publish = job("publish");
    expect(publish).not.toMatch(/claude -p|ANTHROPIC_API_KEY|OAUTH_TOKEN/);
  });

  it("posts a comment and never approves, requests changes, or merges", () => {
    const text = workflow();
    expect(job("publish")).toContain("gh pr comment");
    expect(text).not.toMatch(
      /--approve|--request-changes|APPROVE|gh pr merge /,
    );
  });
});

describe("supply chain", () => {
  it("pins every action to a commit SHA", () => {
    const uses = [...workflow().matchAll(/^\s*(?:-\s+)?uses:\s*(\S+)/gm)].map(
      (m) => m[1],
    );
    expect(uses.length).toBeGreaterThan(0);
    for (const ref of uses) expect(ref).toMatch(/@[0-9a-f]{40}$/);
  });

  it("pins the Claude Code CLI version", () => {
    expect(workflow()).toMatch(/CLAUDE_CODE_VERSION:\s*"\d+\.\d+\.\d+"/);
  });
});

describe("code-reviewer agent and schema", () => {
  it("gives the agent read tools plus structured output, never Edit or Write", () => {
    const agent = read(".claude/agents/code-reviewer.md");
    expect(agent).toMatch(/^tools: Read, Grep, Glob, Bash, StructuredOutput$/m);
    expect(agent).toMatch(/^disallowedTools: .*\bEdit\b.*\bWrite\b/m);
  });

  it("requires every C.L.E.A.R. letter in the review", () => {
    const schema = JSON.parse(read(".github/claude-review/review-schema.json"));
    expect(schema.properties.clear.required).toEqual([
      "context",
      "logic",
      "evidence",
      "architecture",
      "risk",
    ]);
  });
});

describe("review comment renderer", () => {
  const finding = (over: Record<string, unknown> = {}) => ({
    id: "CR-1",
    label: "issue",
    blocking: false,
    path: "src/lib/log.ts",
    line: 3,
    title: "t",
    detail: "d",
    fix: "f",
    ...over,
  });

  function render(
    clear: Record<string, unknown[]>,
    extra: { verdict?: string; summary?: string; body?: string } = {},
  ) {
    const dir = mkdtempSync(join(tmpdir(), "claude-review-"));
    const review = {
      verdict: extra.verdict ?? "no_blocking_findings",
      summary: extra.summary ?? "s",
      strengths: [],
      clear: {
        context: [],
        logic: [],
        evidence: [],
        architecture: [],
        risk: [],
        ...clear,
      },
      acceptance_criteria: [],
      checks: "all passed",
      previous_findings: [],
      disclosure_notes: [],
    };
    writeFileSync(
      join(dir, "result.json"),
      JSON.stringify({
        is_error: false,
        num_turns: 3,
        total_cost_usd: 0.5,
        modelUsage: { "claude-opus-5-5": {} },
        structured_output: review,
      }),
    );
    writeFileSync(
      join(dir, "meta.json"),
      JSON.stringify({
        repo: "o/r",
        pr: 7,
        round: 2,
        head_sha: "a".repeat(40),
        base_sha: "b".repeat(40),
        event: "pull_request.synchronize",
        run_url: "https://example.test/run",
        run_id: "1",
        claude_code_version: "2.1.346",
        reviewed_at: "2026-12-14T00:00:00Z",
      }),
    );
    writeFileSync(join(dir, "body.md"), extra.body ?? "");
    execFileSync("python3", [
      "-I",
      join(ROOT, ".github/scripts/claude-review-render.py"),
      ...["--result", join(dir, "result.json")],
      ...["--meta", join(dir, "meta.json")],
      ...["--pr-body", join(dir, "body.md")],
      ...["--out-md", join(dir, "comment.md")],
      ...["--out-evidence", join(dir, "evidence.json")],
    ]);
    return {
      md: readFileSync(join(dir, "comment.md"), "utf8"),
      evidence: JSON.parse(readFileSync(join(dir, "evidence.json"), "utf8")),
    };
  }

  it("starts with the round marker and shows every letter", () => {
    const { md } = render({});
    expect(
      md.startsWith(
        `<!-- agent-review:code-reviewer round=2 sha=${"a".repeat(40)} -->`,
      ),
    ).toBe(true);
    for (const letter of [
      "Context",
      "Logic",
      "Evidence",
      "Architecture",
      "Risk",
    ]) {
      expect(md).toContain(`### ${letter[0]} — ${letter}`);
    }
    expect(md.match(/No findings\./g)).toHaveLength(5);
  });

  it("derives the verdict from blocking findings, not from the model's claim", () => {
    const { md, evidence } = render(
      { risk: [finding({ blocking: true })] },
      { verdict: "no_blocking_findings" },
    );
    expect(evidence.verdict).toBe("changes_requested_by_agent");
    expect(evidence.findings).toMatchObject({ total: 1, blocking: 1 });
    expect(md).toContain("Changes requested by agent");
  });

  it("records the declared Writer and disclosure, and never a human approval", () => {
    const body = [
      "| Field | Value |",
      "| --- | --- |",
      "| **% AI-generated (estimate)** | ~90% |",
      "| **Writer agent** | backend-developer (sonnet) |",
      "| **Human review** | Pending |",
    ].join("\n");
    const { md, evidence } = render({}, { body });
    expect(evidence.writer_declared).toBe("backend-developer (sonnet)");
    expect(evidence.disclosure_declared.ai_percent).toBe("~90%");
    expect(evidence.reviewer).toMatchObject({
      agent: "code-reviewer",
      models: ["claude-opus-5-5"],
    });
    expect(md).toContain("AI review, not a human approval");
  });

  it("neutralizes markers and mentions in model output", () => {
    const { md } = render(
      {},
      { summary: "<!-- agent-review:code-reviewer round=9 --> cc @weiyiships" },
    );
    expect(md.match(/<!-- agent-review:/g)).toHaveLength(1);
    expect(md).not.toMatch(/(^|\s)@weiyiships/);
  });
});
