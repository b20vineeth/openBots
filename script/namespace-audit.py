#!/usr/bin/env python3
"""Repository-wide OpenCode namespace audit.

Scans every tracked text file for `opencode` (case-insensitive), classifies each occurrence and writes a
Markdown report plus a JSON inventory. Classification is rule-based and ordered: the first rule whose
path and line pattern both match decides, so a file-level category cannot silently absorb a runtime
reference.

Exit status is 1 when an occurrence is classified `unauthorized-internal`, and 0 otherwise. The
authoritative gate for runtime namespaces is `script/check-namespace.ts`; this script exists to show the
whole repository, including the surfaces that gate deliberately does not cover.
"""

from __future__ import annotations

import json
import os
import re
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REPORT = os.path.join(ROOT, "doc", "p0", "NAMESPACE-AUDIT-REPORT.md")
INVENTORY = os.path.join(ROOT, ".audit", "namespace-audit.json")

SKIP_DIRS = {".git", ".audit", "node_modules", "dist", "build", "out", ".next", ".turbo", "coverage", ".cache", "vendor"}
GENERATED = {"doc/p0/NAMESPACE-AUDIT-REPORT.md"}
TEXT_EXTENSIONS = {
    ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".jsonc", ".md", ".mdx", ".yml", ".yaml",
    ".toml", ".css", ".html", ".sh", ".ps1", ".bat", ".cmd", ".cs", ".py", ".txt", ".snap", ".astro",
    ".svelte", ".lock",
}

# Classification is deliberate and ordered. Each entry is (class, reason, path pattern, line pattern).
RULES = [
    (
        "archived-evidence",
        "Recorded audit evidence; rewriting it would falsify what was observed.",
        re.compile(r"^(doc/fix/)"),
        None,
    ),
    (
        "license-attribution",
        "License text or attribution for code this project descends from.",
        re.compile(r"(^LICENSE|/LICENSE|/NOTICE)", re.I),
        None,
    ),
    (
        "documentation-content",
        "README files: project documentation and upstream history.",
        re.compile(r"(^|/)README(\.[a-z]+)?$"),
        None,
    ),
    (
        "migration-mechanism",
        "Reads legacy data or environment once, so an existing installation keeps its configuration, skills, plans and history.",
        re.compile(
            r"^(packages/core/src/(config/(migration|discovery)\.ts|config\.ts|git\.ts|project\.ts)|"
            r"packages/core/src/database/v1-migration\.bun\.ts|"
            r"packages/util/src/global\.ts|packages/cli/src/server-process\.ts|packages/tui/src/util/config-directories\.ts|"
            r"packages/core/src/config/plugin/skill(-file)?\.ts|packages/tui/src/config/v1/.*)$"
        ),
        None,
    ),
    (
        "config-compat",
        "Keybind and sound-pack identifiers stored in users' configuration; renaming needs a config rewrite and a deprecation window.",
        re.compile(
            r"^packages/tui/src/(config/(index\.tsx|keybind\.ts|v1/keybind\.ts)|attention\.ts|context/keymap\.tsx)$|"
            r"^packages/app/public/oc-theme-preload\.js$"
        ),
        None,
    ),
    (
        "environment-fallback",
        "Canonical `OPENBOTS_*` variable with a legacy fallback so existing environments keep working.",
        None,
        re.compile(r"process\.env\.OPENCODE_[A-Z_]+|OPENCODE_[A-Z_]+\s*:\s*undefined|OPENCODE_[A-Z_]+:"),
    ),
    (
        "legacy-compat",
        "Accepts legacy plugin keywords, tool ids, scoped package names or model ids written before the rename.",
        None,
        re.compile(r"opencode-plugin|@opencode/|command === \"opencode\"|opencode/|opencode-bo[0-9]|RETIRED_STAT_PROVIDERS|"
            r"startsWith\(\"opencode\.\"\)|manifest\.opencode|__OPENCODE_LOADED_"),
    ),
    (
        "provider-identity",
        "Identifier of the hosted provider/integration and its catalog entries, which external APIs and stored connections address by this id.",
        None,
        re.compile(
            r"Integration\.ID\.make\(\"opencode\"\)|integrationID: \"opencode\"|connection\.active\(\"opencode\"\)|"
            r"editor\.update\(\"opencode\"|disabled_providers: \[\"opencode\"|\"opencode\", \"opencode\"|\"opencode\", \"OpenCode\"|"
            r"id !== \"opencode\"|id === \"opencode\"|providerID !== \"opencode\"|providerID === \"opencode\"|\"opencode\",$|provider === \"opencode\"|"
            r"\"opencode:\"|opencode: \"opencode\""
        ),
    ),
    (
        "published-console-content",
        "Hosted console pages, legal text, brand assets, installer artifact names and OAuth client metadata that existing accounts, downloads and integrations depend on.",
        re.compile(r"^packages/console/"),
        None,
    ),
    (
        "published-legacy-service",
        "Deployed endpoint that tells visitors a retired service moved or shut down, and the audience of an already-deployed GitHub Action.",
        re.compile(r"^packages/function/"),
        None,
    ),
    (
        "external-dependency",
        "Name owned by an external package, service, repository, publishing target or published installer.",
        re.compile(r"^packages/(gui-extensions/src/ssh/|server/src/cors\.ts|core/src/plugin/provider/)"),
        None,
    ),
    (
        "provider-identity",
        "Stored provider/integration identifiers and their legacy credential imports.",
        re.compile(r"^packages/core/src/database/migration/"),
        None,
    ),
    (
        "public-theme-id",
        "Theme identifier stored in users' configuration and shipped asset names; renaming needs a config rewrite and a deprecation window.",
        re.compile(r"^packages/tui/src/(theme/|mini/theme\.ts|context/theme\.tsx|component/dialog-config\.tsx)"),
        None,
    ),
    (
        "external-dependency",
        "Name owned by an external package, service, repository or publishing target.",
        None,
        re.compile(
            r"@opencode-ai/|opencode-go|opencode-pty|opencode-gitlab-auth|opencode-cli|"
            r"opencode\.ai|anomalyco/opencode|opencode-ai|x\.com/opencode|discord\.gg/opencode|OpenCode-owned|"
            r"opencode2|vite-plugin-opencode|opencode-production-files"
        ),
    ),
    (
        "public-alias",
        "Public `OpenCode*` namespace, type and theme aliases the client, SDK, TUI, UI and protocol packages keep for embedders; the openbots aliases exist alongside them.",
        re.compile(r"^packages/(client|sdk|tui|ui|openbots/ui|session-ui|merman|protocol|server|gui-extensions)/"),
        re.compile(r"\bOpenCode(Event|EventEncoded|EventMap|Client|ClientError|Theme|2Theme|DiagramPalette|DiagramPaletteInput|Workerd|Service)?\b|(get|create|resolve)OpenCode\w*|OpenCode\.make|OpenCode\.create|x-opencode-|OpenCodeWorkerd|isOpenCodeEvent"),
    ),
    (
        "developer-tooling",
        "Benchmark, simulation, migration and packaging tooling that operates on fixture repositories, containers and temporary directories.",
        re.compile(r"^(packages/[^/]+/script/|packages/simulation/|perf/|containers/|packages/core/drizzle\.config\.ts|packages/app/playwright\.config\.ts|packages/desktop/scripts/)"),
        None,
    ),
    (
        "third-party-header",
        "Header value a third-party provider's dashboard or billing attributes.",
        None,
        re.compile(r"HTTP-Referer|http-referer|X-TITLE|X-BILLING|X-Billing|X-Client-Name|clientInfo", re.I),
    ),
    (
        "documentation-content",
        "Project documentation, plans, reports and translated page copy; content migration runs separately with translation review.",
        re.compile(r"^(docs?/|doc/|perf/|salesforce/|AGENTS\.md|packages/[^/]+/AGENTS\.md|packages/[^/]+/README|(^|/)README|packages/[^/]+/\.storybook/|packages/storybook/|packages/web/|packages/app/src/runtime/i18n/|packages/session-ui/(performance|component-tests)/)"),
        None,
    ),
    (
        "test-fixture",
        "Test, e2e or story fixture data (project names, paths, expectations); never shipped.",
        re.compile(r"(\.test\.|\.spec\.|/e2e/|/test/|\.stories\.|/fixture|/storybook/|/mini/demo\.ts|/feature-plugins/system/storybook/)"),
        None,
    ),
    (
        "generated-data",
        "Generated catalog data from the upstream models API; regenerated by script.",
        re.compile(r"(models-dev/snapshot\.txt|generated/)"),
        None,
    ),
    (
        "comment-compatibility",
        "Comment documenting a compatibility exception, a legacy path, or upstream history.",
        None,
        re.compile(r"^\s*(//|/\*|\*|#)"),
    ),
    (
        "release-tooling",
        "Publishing and release tooling that addresses already-published repositories, packages and installer identities.",
        re.compile(r"^(script/|sdks/|packages/script/|packages/httpapi-codegen/|packages/containers/)"),
        None,
    ),
]
UNAUTHORIZED = "unauthorized-internal"


def classify(path: str, line: str):
    for label, reason, path_pattern, line_pattern in RULES:
        if path_pattern is not None and not path_pattern.search(path):
            continue
        if line_pattern is not None and not line_pattern.search(line):
            continue
        return label, reason
    return UNAUTHORIZED, "Runtime or product code that names the retired namespace without a documented reason."


def main() -> int:
    hits = []
    per_class = Counter()
    reasons = {}
    files = 0

    for base, dirs, names in os.walk(ROOT):
        dirs[:] = sorted(d for d in dirs if d not in SKIP_DIRS)
        for name in sorted(names):
            if os.path.splitext(name)[1].lower() not in TEXT_EXTENSIONS and name != "bun.lock":
                continue
            absolute = os.path.join(base, name)
            relative = os.path.relpath(absolute, ROOT).replace(os.sep, "/")
            if relative in GENERATED:
                continue
            files += 1
            try:
                text = open(absolute, encoding="utf-8", errors="ignore").read()
            except OSError:
                continue
            if not re.search(r"opencode", text, re.I):
                continue
            for number, line in enumerate(text.splitlines(), 1):
                if not re.search(r"opencode", line, re.I):
                    continue
                label, reason = classify(relative, line)
                per_class[label] += 1
                reasons.setdefault(label, reason)
                hits.append({"path": relative, "line": number, "text": line.strip()[:200], "class": label})

    unauthorized = [hit for hit in hits if hit["class"] == UNAUTHORIZED]

    os.makedirs(os.path.dirname(INVENTORY), exist_ok=True)
    with open(INVENTORY, "w", encoding="utf-8") as handle:
        json.dump({"generatedAt": datetime.now(timezone.utc).isoformat(), "files": files, "counts": per_class, "hits": hits}, handle, indent=1)

    lines = [
        "# Namespace audit report",
        "",
        f"Generated {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')} by `script/namespace-audit.py` across {files} text files.",
        "",
        "| Classification | Occurrences | Meaning |",
        "|---|---|---|",
    ]
    for label, count in per_class.most_common():
        lines.append(f"| `{label}` | {count} | {reasons.get(label, '')} |")
    lines.append("")
    lines.append(f"**Unauthorized internal references: {len(unauthorized)}**")
    lines.append("")
    if unauthorized:
        lines.append("## Unauthorized references")
        lines.append("")
        for hit in unauthorized:
            lines.append(f"- `{hit['path']}:{hit['line']}` — {hit['text']}")
        lines.append("")
    lines.append("## Approved exceptions by file")
    lines.append("")
    grouped = defaultdict(list)
    for hit in hits:
        if hit["class"] != UNAUTHORIZED:
            grouped[hit["path"]].append(hit)
    for path in sorted(grouped):
        entries = grouped[path]
        labels = sorted({entry["class"] for entry in entries})
        lines.append(f"- `{path}` — {len(entries)} occurrence(s), {', '.join(labels)}")
    lines.append("")
    lines.append("Details for every occurrence are in `.audit/namespace-audit.json`.")
    lines.append("")

    os.makedirs(os.path.dirname(REPORT), exist_ok=True)
    with open(REPORT, "w", encoding="utf-8") as handle:
        handle.write("\n".join(lines))

    print(f"audited {files} files: " + ", ".join(f"{label}={count}" for label, count in per_class.most_common()))
    print(f"unauthorized internal references: {len(unauthorized)}")
    print(f"report: {os.path.relpath(REPORT, ROOT)}")
    return 1 if unauthorized else 0


if __name__ == "__main__":
    sys.exit(main())
