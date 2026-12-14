"""Render the code-reviewer agent's structured CI output as a PR comment.

Used by .github/workflows/claude-review.yml in the publish job, which never
runs Claude and only ever sees data, never PR code: this script is checked out
from the base branch.

Inputs:
  --result    the `claude -p --output-format json` result file
  --meta      JSON written by the review job (PR, round, SHAs, versions, run URL)
  --pr-body   the PR description (to read the AI disclosure table)
Outputs:
  --out-md        Markdown comment body
  --out-evidence  JSON evidence record (also embedded in the comment)

The comment embeds the evidence as `<!-- review-evidence {...} -->`, so
.github/scripts/review-evidence.py can rebuild the course evidence table from
PR comments long after workflow artifacts expire.
"""

import argparse
import json
import re
import sys

LETTERS = [
    ("context", "C — Context"),
    ("logic", "L — Logic"),
    ("evidence", "E — Evidence"),
    ("architecture", "A — Architecture"),
    ("risk", "R — Risk"),
]
STATUS = {"met": "Met", "partly_met": "Partly met", "not_met": "Not met", "not_applicable": "N/A"}
DISCLOSURE_FIELDS = {
    "ai_percent": r"%\s*AI-generated",
    "estimation_method": r"Estimation method",
    "ai_tool_model": r"AI tool and model",
    "writer_agent": r"Writer agent",
    "reviewer_agent": r"Reviewer agent",
    "security_audit": r"Security audit",
    "sast": r"SAST",
    "automated_tests": r"Automated tests",
    "human_review": r"Human review",
}


def clean(text):
    """Model output is untrusted: keep it from forging markers, pinging people,
    or breaking out of the comment's structure."""
    text = str(text or "")
    text = text.replace("<!--", "&lt;!--").replace("-->", "--&gt;")
    text = re.sub(r"(?<![\w`])@(?=[A-Za-z0-9-])", "@\u200b", text)  # no @mentions
    return text.strip()


def cell(text):
    return clean(text).replace("|", "\\|").replace("\n", " ")


def parse_disclosure(body):
    """Read the PR template's AI disclosure table. Values are what the PR author
    wrote; they are recorded as declared, not verified."""
    out = {}
    body = re.sub(r"<!--.*?-->", "", body or "", flags=re.S)
    for key, label in DISCLOSURE_FIELDS.items():
        m = re.search(r"^\|\s*\*\*\s*" + label + r"[^|]*\|\s*(.*?)\s*\|\s*$", body, flags=re.M | re.I)
        value = m.group(1).strip() if m else ""
        out[key] = value or None
    return out


def location(f, repo, sha):
    path, line = f.get("path") or "", f.get("line")
    if not path:
        return "PR"
    anchor = f"#L{line}" if line else ""
    label = f"{path}:{line}" if line else path
    return f"[`{label}`](https://github.com/{repo}/blob/{sha}/{path}{anchor})"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--result", required=True)
    ap.add_argument("--meta", required=True)
    ap.add_argument("--pr-body", required=True)
    ap.add_argument("--out-md", required=True)
    ap.add_argument("--out-evidence", required=True)
    a = ap.parse_args()

    meta = json.load(open(a.meta, encoding="utf-8"))
    result = json.load(open(a.result, encoding="utf-8"))
    review = result.get("structured_output")
    if not isinstance(review, dict) or result.get("is_error"):
        print(f"No valid structured review (subtype={result.get('subtype')}, is_error={result.get('is_error')})", file=sys.stderr)
        return 2
    disclosure = parse_disclosure(open(a.pr_body, encoding="utf-8").read())

    repo, pr, rnd, sha = meta["repo"], meta["pr"], meta["round"], meta["head_sha"]
    findings = [dict(f, letter=k) for k, _ in LETTERS for f in review["clear"].get(k, [])]
    blocking = [f for f in findings if f.get("blocking")]
    # The verdict follows the findings, whatever the model wrote.
    verdict = "changes_requested_by_agent" if blocking else review["verdict"]
    if verdict == "changes_requested_by_agent" and not blocking:
        verdict = "no_blocking_findings"
    models = sorted((result.get("modelUsage") or {}).keys()) or [meta.get("agent_model", "unknown")]

    evidence = {
        "schema": 1,
        "repo": repo,
        "pr": pr,
        "round": rnd,
        "head_sha": sha,
        "base_sha": meta["base_sha"],
        "event": meta["event"],
        "reviewer": {
            "agent": "code-reviewer",
            "definition": f".claude/agents/code-reviewer.md@{meta['base_sha'][:12]}",
            "models": models,
            "claude_code": meta["claude_code_version"],
            "context": "separate headless session in GitHub Actions (read-only tools)",
        },
        "writer_declared": disclosure.get("writer_agent"),
        "disclosure_declared": disclosure,
        "verdict": verdict,
        "findings": {
            "total": len(findings),
            "blocking": len(blocking),
            "by_letter": {k: len(review["clear"].get(k, [])) for k, _ in LETTERS},
        },
        "previous_findings": review.get("previous_findings", []),
        "num_turns": result.get("num_turns"),
        "cost_usd": result.get("total_cost_usd"),
        "run_url": meta["run_url"],
        "reviewed_at": meta["reviewed_at"],
    }

    md = [
        f"<!-- agent-review:code-reviewer round={rnd} sha={sha} -->",
        f"## 🤖 C.L.E.A.R. review — round {rnd} (code-reviewer, {', '.join(models)})",
        "",
        f"Reviewed `{meta['base_sha'][:12]}...{sha[:12]}` on `{meta['event']}`. "
        "Independent headless session with read-only tools; the Reviewer changed no code.",
        "",
        "**Verdict:** "
        + ("❌ Changes requested by agent" if verdict == "changes_requested_by_agent" else "✅ No blocking findings — ready for human review"),
        f"({len(blocking)} blocking, {len(findings)} total)",
        "",
        clean(review.get("summary")),
        "",
    ]
    if review.get("strengths"):
        md += ["**Strengths**", ""] + [f"- {clean(s)}" for s in review["strengths"]] + [""]

    for key, title in LETTERS:
        md.append(f"### {title}")
        items = review["clear"].get(key, [])
        if not items:
            md += ["No findings.", ""]
            continue
        for f in items:
            label = f"{f['label']} ({'blocking' if f.get('blocking') else 'non-blocking'})"
            md.append(f"- **{cell(f['id'])}** `{label}` {location(f, repo, sha)} — **{clean(f['title'])}**")
            md.append(f"  {clean(f['detail'])}")
            if f.get("fix"):
                md.append(f"  _Required change:_ {clean(f['fix'])}")
        md.append("")

    if review.get("acceptance_criteria"):
        md += ["### Acceptance criteria", "", "| Criterion | Status | Evidence |", "| --- | --- | --- |"]
        md += [f"| {cell(c['criterion'])} | {STATUS.get(c['status'], c['status'])} | {cell(c['evidence'])} |" for c in review["acceptance_criteria"]]
        md.append("")
    md += ["### Checks", "", clean(review.get("checks")) or "Not reported.", ""]
    if review.get("previous_findings"):
        md += [f"### Follow-up on earlier rounds", "", "| Finding | Status | Evidence |", "| --- | --- | --- |"]
        md += [f"| {cell(p['id'])} | {cell(p['status']).replace('_', ' ')} | {cell(p['evidence'])} |" for p in review["previous_findings"]]
        md.append("")

    shown = lambda v: cell(v) if v else "_not declared_"
    md += [
        "### Writer/Reviewer record (course evidence)",
        "",
        "| | |",
        "| --- | --- |",
        f"| **Writer (declared in PR body)** | {shown(disclosure.get('writer_agent'))} |",
        f"| **Reviewer** | `code-reviewer` agent (`.claude/agents/code-reviewer.md` at base `{meta['base_sha'][:12]}`), {', '.join(models)}, Claude Code {meta['claude_code_version']} |",
        f"| **% AI-generated (declared)** | {shown(disclosure.get('ai_percent'))} |",
        f"| **AI tool and model (declared)** | {shown(disclosure.get('ai_tool_model'))} |",
        f"| **Human review (declared)** | {shown(disclosure.get('human_review'))} |",
        f"| **Run** | [{meta['run_id']}]({meta['run_url']}) · {result.get('num_turns', '?')} turns · ${result.get('total_cost_usd') or 0:.2f} |",
        "",
    ]
    if review.get("disclosure_notes"):
        md += ["**AI disclosure notes**", ""] + [f"- {clean(n)}" for n in review["disclosure_notes"]] + [""]
    md += [
        "_AI review, not a human approval. A team member must still review this PR (C.L.E.A.R. step 4). "
        "Fixes go back to the Writer; this reviewer never edits, approves, or merges._",
        "",
        "<!-- review-evidence " + json.dumps(evidence, separators=(",", ":")).replace("--", "\\u002d\\u002d") + " -->",
    ]

    open(a.out_md, "w", encoding="utf-8").write("\n".join(md) + "\n")
    json.dump(evidence, open(a.out_evidence, "w", encoding="utf-8"), indent=2)
    return 0


if __name__ == "__main__":
    sys.exit(main())
