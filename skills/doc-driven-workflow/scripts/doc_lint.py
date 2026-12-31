#!/usr/bin/env python3
"""Validate docs/ against the doc specification.

Checks: YAML frontmatter (title/type/status/updated), valid enum values,
relative link targets, and mkdocs.yml nav coverage.

Usage:
    python3 doc_lint.py [--root PROJECT_ROOT] [--fix-nav] [--quiet]
"""

from __future__ import annotations

import argparse
import re
import sys
from datetime import date
from pathlib import Path

VALID_TYPES = {
    "index", "tutorial", "howto", "reference", "explanation",
    "overview", "roadmap", "spec", "module", "adr",
}
VALID_STATUSES = {"draft", "active", "deprecated", "archived"}
FM_RE = re.compile(r"^---\n(.*?)\n---\n", re.DOTALL)
LINK_RE = re.compile(r"(?P<bang>!?)\[[^\]]*\]\((?P<target>[^)\s]+)(?:\s+\"[^\"]*\")?\)")
NAV_ITEM_RE = re.compile(r"^\s*-\s+[^:]+:\s*([^\s#][^#]*?)\s*(?:#.*)?$")


def parse_frontmatter(text: str) -> dict[str, str]:
    match = FM_RE.match(text)
    if not match:
        return {}
    result: dict[str, str] = {}
    for line in match.group(1).splitlines():
        if ":" in line and not line.lstrip().startswith("-"):
            key, _, value = line.partition(":")
            result[key.strip()] = value.strip().strip("\"'")
    return result


def parse_nav_paths(mkdocs_yml: Path) -> list[str]:
    """Extract doc paths referenced under nav: without requiring PyYAML."""
    if not mkdocs_yml.exists():
        return []
    paths: list[str] = []
    in_nav = False
    for line in mkdocs_yml.read_text(encoding="utf-8").splitlines():
        if re.match(r"^nav:\s*(?:#.*)?$", line):
            in_nav = True
            continue
        if in_nav and line and not line[0].isspace() and not line.lstrip().startswith("#"):
            break
        if not in_nav:
            continue
        m = NAV_ITEM_RE.match(line)
        if m:
            paths.append(m.group(1).strip().strip("\"'"))
    return paths


def fix_nav(mkdocs_yml: Path, docs: list[Path]) -> int:
    """Append missing docs to nav using PyYAML, preserving existing entries."""
    try:
        import yaml  # type: ignore
    except ImportError:
        print("ERROR: --fix-nav requires PyYAML (pip install pyyaml)", file=sys.stderr)
        return 2
    data = yaml.safe_load(mkdocs_yml.read_text(encoding="utf-8")) or {}
    nav = data.get("nav") or []
    listed = set(parse_nav_paths(mkdocs_yml))
    missing = sorted(
        str(p.relative_to(mkdocs_yml.parent / "docs"))
        for p in docs
        if str(p.relative_to(mkdocs_yml.parent / "docs")) not in listed
    )
    if not missing:
        return 0
    extra = [{"其他文档": missing}]
    data["nav"] = nav + extra
    mkdocs_yml.write_text(
        yaml.safe_dump(data, allow_unicode=True, sort_keys=False), encoding="utf-8"
    )
    print(f"FIXED: added {len(missing)} page(s) to nav: {', '.join(missing)}")
    return 0


def resolve_link(doc: Path, docs_dir: Path, target: str) -> Path | None:
    if target.startswith(("http://", "https://", "mailto:", "tel:")):
        return None
    raw = target.split("#", 1)[0].split("?", 1)[0]
    if not raw:
        return None
    candidate = (doc.parent / raw).resolve()
    if candidate.is_file():
        return candidate
    if candidate.suffix == "" and (candidate / "index.md").is_file():
        return candidate / "index.md"
    if candidate.suffix == ".md" and (candidate.with_suffix("") / "index.md").is_file():
        return candidate.with_suffix("") / "index.md"
    return candidate


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--root", type=Path, default=Path.cwd(), help="Project root containing mkdocs.yml and docs/")
    ap.add_argument("--fix-nav", action="store_true", help="Append missing pages to nav (requires PyYAML)")
    ap.add_argument("--quiet", action="store_true", help="Only print errors and summary")
    args = ap.parse_args()

    root = args.root.resolve()
    docs_dir = root / "docs"
    mkdocs_yml = root / "mkdocs.yml"
    errors: list[str] = []
    warnings: list[str] = []

    if not docs_dir.is_dir():
        print(f"ERROR: docs/ not found: {docs_dir}", file=sys.stderr)
        return 1
    if not mkdocs_yml.is_file():
        print(f"ERROR: mkdocs.yml not found: {mkdocs_yml}", file=sys.stderr)
        return 1

    docs = sorted(docs_dir.rglob("*.md"))
    nav_paths = parse_nav_paths(mkdocs_yml)
    nav_set = set(nav_paths)
    rel_docs = {str(p.relative_to(docs_dir)) for p in docs}

    for doc in docs:
        rel = doc.relative_to(root)
        text = doc.read_text(encoding="utf-8")
        fm = parse_frontmatter(text)
        if not fm:
            errors.append(f"{rel}: missing YAML frontmatter")
            continue
        for field in ("title", "type", "status", "updated"):
            if not fm.get(field):
                errors.append(f"{rel}: missing frontmatter field '{field}'")
        if fm.get("type") and fm["type"] not in VALID_TYPES:
            errors.append(f"{rel}: invalid type '{fm['type']}' (allowed: {', '.join(sorted(VALID_TYPES))})")
        if fm.get("status") and fm["status"] not in VALID_STATUSES:
            errors.append(f"{rel}: invalid status '{fm['status']}' (allowed: {', '.join(sorted(VALID_STATUSES))})")
        if fm.get("updated"):
            try:
                date.fromisoformat(fm["updated"])
            except ValueError:
                errors.append(f"{rel}: 'updated' must be YYYY-MM-DD, got '{fm['updated']}'")

        stripped = FM_RE.sub("", text)
        for m in LINK_RE.finditer(stripped):
            target = m.group("target")
            resolved = resolve_link(doc, docs_dir, target)
            if resolved is None:
                continue
            if not resolved.exists():
                errors.append(f"{rel}: broken {'image' if m.group('bang') else 'link'} -> {target}")
            elif resolved.suffix == ".md" and not resolved.is_file():
                errors.append(f"{rel}: broken link -> {target}")

        if str(doc.relative_to(docs_dir)) not in nav_set:
            errors.append(f"{rel}: not listed in mkdocs.yml nav")

    for nav_path in nav_paths:
        if nav_path.endswith((".md", ".png", ".jpg", ".svg")):
            target = (docs_dir / nav_path).resolve()
            if not target.is_file():
                errors.append(f"mkdocs.yml nav: target not found -> {nav_path}")
        elif nav_path not in rel_docs and not (docs_dir / nav_path).is_dir():
            warnings.append(f"mkdocs.yml nav: '{nav_path}' has no matching docs/ file")

    if args.fix_nav:
        rc = fix_nav(mkdocs_yml, docs)
        if rc:
            return rc
        if not warnings and not [e for e in errors if "not listed in mkdocs.yml" not in e]:
            return 0

    if not args.quiet:
        for w in warnings:
            print(f"WARN: {w}")
    for e in errors:
        print(f"ERROR: {e}")

    print(f"Checked {len(docs)} doc(s), {len(nav_paths)} nav entry(s): "
          f"{len(errors)} error(s), {len(warnings)} warning(s)")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
