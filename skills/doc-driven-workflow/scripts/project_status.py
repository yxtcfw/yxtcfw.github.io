#!/usr/bin/env python3
"""Summarize project state from docs/dev/ and suggest the next step.

Usage:
    python3 project_status.py [--root PROJECT_ROOT] [--json] [--stale-days 30]
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import date
from pathlib import Path

FM_RE = re.compile(r"^---\n(.*?)\n---\n", re.DOTALL)


def parse_fm(text: str) -> dict[str, str]:
    m = FM_RE.match(text)
    if not m:
        return {}
    out = {}
    for line in m.group(1).splitlines():
        if ":" in line and not line.lstrip().startswith("-"):
            k, _, v = line.partition(":")
            out[k.strip()] = v.strip().strip("\"'")
    return out


def scan_dir(path: Path) -> list[dict[str, str]]:
    items = []
    if not path.is_dir():
        return items
    for md in sorted(path.glob("*.md")):
        if md.name == "index.md":
            continue
        fm = parse_fm(md.read_text(encoding="utf-8"))
        items.append({
            "path": str(md),
            "title": fm.get("title", md.stem),
            "type": fm.get("type", ""),
            "status": fm.get("status", ""),
            "updated": fm.get("updated", ""),
        })
    return items


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--root", type=Path, default=Path.cwd())
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--stale-days", type=int, default=30)
    args = ap.parse_args()

    root = args.root.resolve()
    dev = root / "docs" / "dev"
    overview = parse_fm((dev / "overview.md").read_text(encoding="utf-8")) if (dev / "overview.md").is_file() else {}
    roadmap_text = (dev / "roadmap.md").read_text(encoding="utf-8") if (dev / "roadmap.md").is_file() else ""
    tasks = []
    for line in roadmap_text.splitlines():
        m = re.match(r"^\s*-\s*\[( |x|X)\]\s+(.+)$", line)
        if m:
            tasks.append({"done": m.group(1).lower() == "x", "text": m.group(2).strip()})

    specs = scan_dir(dev / "specs")
    modules = scan_dir(dev / "modules")
    adrs = scan_dir(dev / "adr")

    stale: list[str] = []
    today = date.today()
    for item in specs + modules + adrs:
        if item["updated"]:
            try:
                days = (today - date.fromisoformat(item["updated"])).days
                if days > args.stale_days:
                    stale.append(f"{Path(item['path']).relative_to(root)} ({days}d)")
            except ValueError:
                pass

    active_specs = [s for s in specs if s["status"] in ("active", "draft")]
    pending_tasks = [t for t in tasks if not t["done"]]

    if pending_tasks:
        suggestion = f"按路线图推进：{pending_tasks[0]['text']}"
    elif active_specs:
        suggestion = f"实现活跃 Spec：{active_specs[0]['title']}"
    elif stale:
        suggestion = "执行 Sync：更新落后文档并运行 doc_lint.py 与 make build"
    else:
        suggestion = "文档与任务均已同步；可新增 Spec 规划下一阶段"

    summary = {
        "project": overview.get("project") or overview.get("title", root.name),
        "project_type": overview.get("project_type", "未声明"),
        "status": overview.get("status", "未声明"),
        "specs": {"total": len(specs), "active": len(active_specs),
                  "archived": sum(1 for s in specs if s["status"] == "archived")},
        "modules": len(modules),
        "adrs": len(adrs),
        "roadmap": {"total": len(tasks), "done": sum(1 for t in tasks if t["done"]),
                    "pending": len(pending_tasks)},
        "stale_docs": stale,
        "suggested_next_step": suggestion,
    }

    if args.json:
        print(json.dumps(summary, ensure_ascii=False, indent=2))
        return 0

    print(f"项目：{summary['project']}（类型：{summary['project_type']}，状态：{summary['status']}）")
    print(f"Spec：{summary['specs']['active']} 活跃 / {summary['specs']['archived']} 归档 / {summary['specs']['total']} 总计")
    print(f"模块文档：{summary['modules']}   ADR：{summary['adrs']}")
    print(f"路线图：{summary['roadmap']['done']}/{summary['roadmap']['total']} 完成，{summary['roadmap']['pending']} 待办")
    if active_specs:
        print("活跃 Spec：")
        for s in active_specs:
            print(f"  - {s['title']} [{s['status']}]")
    if pending_tasks:
        print("待办任务：")
        for t in pending_tasks[:5]:
            print(f"  - [ ] {t['text']}")
    if stale:
        print(f"超过 {args.stale_days} 天未更新的文档：{', '.join(stale)}")
    print(f"建议下一步：{suggestion}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
