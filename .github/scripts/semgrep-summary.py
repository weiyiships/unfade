"""Turn Semgrep JSON results into the Markdown posted on a pull request.

Used by .github/scripts/semgrep-scan.sh. Prints rule ids, severities,
locations, and rule messages only: never the matched source text, so a
detected secret is never repeated in a PR comment.
"""

import argparse
import json
from collections import Counter

MARKER = "<!-- unfade-semgrep-sast -->"
SEVERITIES = ("ERROR", "WARNING", "INFO")


def load(path):
    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    return data.get("results", []), data.get("errors", [])


def dedupe(results):
    """The same rule can ship in two registry packs; report each hit once."""
    seen, out = set(), []
    for r in results:
        key = (r["check_id"], r["path"], r["start"]["line"], r["start"]["col"])
        if key not in seen:
            seen.add(key)
            out.append(r)
    return out


def short_rule(check_id):
    return check_id.rsplit(".", 1)[-1]


def one_line(text, limit=160):
    text = " ".join(str(text).split())
    return text if len(text) <= limit else text[: limit - 1] + "…"


def table(results):
    rows = ["| Severity | Rule | Location | Message |", "| --- | --- | --- | --- |"]
    order = {s: i for i, s in enumerate(SEVERITIES)}
    for r in sorted(
        results,
        key=lambda r: (order.get(r["extra"].get("severity"), 9), r["path"], r["start"]["line"]),
    ):
        msg = one_line(r["extra"].get("message", "")).replace("|", "\\|")
        rows.append(
            f"| {r['extra'].get('severity', '?')} | `{short_rule(r['check_id'])}` "
            f"| `{r['path']}:{r['start']['line']}` | {msg} |"
        )
    return "\n".join(rows)


def counts(results):
    c = Counter(r["extra"].get("severity", "?") for r in results)
    return " · ".join(f"{s}: {c.get(s, 0)}" for s in SEVERITIES)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--all", required=True)
    p.add_argument("--app", required=True)
    p.add_argument("--new", action="append", default=[])
    p.add_argument("--baseline")
    p.add_argument("--version", default="unknown")
    p.add_argument("--head", default="unknown")
    a = p.parse_args()

    all_results, all_errors = load(a.all)
    app_results, app_errors = load(a.app)
    full = dedupe(all_results + app_results)
    errors = all_errors + app_errors

    out = [MARKER, "## Semgrep CE (SAST) results", ""]
    out.append(f"Semgrep `{a.version}` (Community Edition, `--oss-only`) at `{a.head[:12]}`.")
    out.append(
        "Rulesets: project rules (`.semgrep/rules/unfade.yml`), `p/secrets`, "
        "`p/github-actions`, `p/dockerfile` on all tracked files; `p/owasp-top-ten`, "
        "`p/typescript`, `p/react`, `p/nextjs`, `p/nodejsscan`, `p/jwt`, `p/python` on "
        "application code (tests and e2e excluded)."
    )
    out.append("")

    if a.baseline:
        new = []
        for path in a.new:
            new += load(path)[0]
        new = dedupe(new)
        new_errors = sum(1 for r in new if r["extra"].get("severity") == "ERROR")
        gate = "❌ **Fail**" if new_errors else "✅ **Pass**"
        out.append(f"### Introduced by this PR (vs `{a.baseline[:12]}`): {gate}")
        out.append("")
        out.append(f"{len(new)} new finding(s). {counts(new)}. Only new ERROR findings fail the check.")
        out.append("")
        if new:
            out.append(table(new))
            out.append("")

    out.append(f"### Whole repository: {len(full)} finding(s)")
    out.append("")
    out.append(counts(full) + ". Existing findings are triaged by the security-auditor; they don't fail the check.")
    out.append("")
    if full:
        out.append("<details><summary>All findings</summary>")
        out.append("")
        out.append(table(full))
        out.append("")
        out.append("</details>")
        out.append("")
    if errors:
        kinds = sorted({str(e.get("type", ["?"])[0] if isinstance(e.get("type"), list) else e.get("type")) for e in errors})
        out.append(f"⚠️ Semgrep reported {len(errors)} scan warning(s) or error(s) ({', '.join(kinds)}); the affected files may be only partly scanned. See the workflow log.")
        out.append("")
    out.append("_Posted by `.github/workflows/semgrep.yml`; full SARIF is in the workflow artifacts and the Security tab._")
    print("\n".join(out))


if __name__ == "__main__":
    main()
