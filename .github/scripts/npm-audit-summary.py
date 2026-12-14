"""Summarize `npm audit --json` results as Markdown for the PR and job summary.

Used by the dependency-audit job in .github/workflows/ci.yml:
  python3 -I npm-audit-summary.py --prod prod.json --all all.json \
      --prod-status 0 --all-status 0 --sig-status 0
"""

import argparse
import json

MARKER = "<!-- unfade-npm-audit -->"
LEVELS = ("critical", "high", "moderate", "low", "info")


def load(path):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, json.JSONDecodeError):
        return {}


def counts(data):
    v = (data.get("metadata") or {}).get("vulnerabilities") or {}
    return " · ".join(f"{lvl}: {v.get(lvl, 0)}" for lvl in LEVELS)


def rows(data):
    out = []
    order = {lvl: i for i, lvl in enumerate(LEVELS)}
    vulns = sorted((data.get("vulnerabilities") or {}).items(), key=lambda kv: (order.get(kv[1].get("severity"), 9), kv[0]))
    for name, v in vulns:
        advisories = [x for x in v.get("via", []) if isinstance(x, dict)]
        titles = "; ".join(f"[{a.get('title', 'advisory')}]({a.get('url', '')})" for a in advisories[:2]) or "via " + ", ".join(
            x for x in v.get("via", []) if isinstance(x, str)
        )
        fix = v.get("fixAvailable")
        fix_text = "no" if not fix else ("yes" if fix is True else f"`{fix.get('name')}@{fix.get('version')}`" + (" (major)" if fix.get("isSemVerMajor") else ""))
        out.append(f"| {v.get('severity')} | `{name}` | {'direct' if v.get('isDirect') else 'transitive'} | {titles} | {fix_text} |")
    return out


def gate(status, label):
    return f"✅ {label}" if status == 0 else f"❌ {label}"


def sig_cell(status):
    if status == 0:
        return "✅ verified"
    if status == 2:
        return "⚠️ unverifiable: the npm client couldn't fetch a registry key (EMISSINGSIGNATUREKEY) after 3 attempts; not gating. Re-run the job."
    return "❌ failed: see the job log"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--prod", required=True)
    ap.add_argument("--all", required=True)
    ap.add_argument("--prod-status", type=int, required=True)
    ap.add_argument("--all-status", type=int, required=True)
    ap.add_argument("--sig-status", type=int, required=True)
    a = ap.parse_args()
    prod, alld = load(a.prod), load(a.all)

    md = [
        MARKER,
        "## Dependency audit (npm audit)",
        "",
        "| Gate | Result |",
        "| --- | --- |",
        f"| Production dependencies, moderate or worse (`npm audit --omit=dev --audit-level=moderate`) | {gate(a.prod_status, counts(prod))} |",
        f"| All dependencies, high or worse (`npm audit --audit-level=high`) | {gate(a.all_status, counts(alld))} |",
        f"| Registry signatures and attestations (`npm audit signatures`) | {sig_cell(a.sig_status)} |",
        "",
    ]
    table = rows(alld)
    if table:
        md += [
            "<details><summary>All advisories (including dev dependencies below the gate)</summary>",
            "",
            "| Severity | Package | Type | Advisory | Fix available |",
            "| --- | --- | --- | --- | --- |",
            *table,
            "",
            "</details>",
            "",
        ]
    else:
        md += ["No known vulnerabilities.", ""]
    md.append("_Posted by the `dependency-audit` job in `.github/workflows/ci.yml`. Fixes go through a dependency PR approved by the team (CLAUDE.md Do's); CI never runs `npm audit fix`._")
    print("\n".join(md))


if __name__ == "__main__":
    main()
