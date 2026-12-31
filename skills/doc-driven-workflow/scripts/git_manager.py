#!/usr/bin/env python3
"""Read-only Git management assistant for the doc-driven workflow.

Inspects working tree status, detects documentation drift against code
changes, and proposes Conventional Commits messages. NEVER writes to Git
history (no commit / push / reset / checkout / rebase).

Usage:
    python3 git_manager.py [--root PATH] status [--json]
    python3 git_manager.py [--root PATH] drift [--json]
    python3 git_manager.py [--root PATH] suggest [--type TYPE] [--scope SCOPE]
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

IGNORED_TOP = {".git", ".workbuddy", "docs", "site", "dist", "__pycache__", ".venv"}
SENSITIVE = (".env", "id_rsa", "credentials", ".pem", "secret", "token")


def git(root: Path, *args: str) -> tuple[int, str]:
    try:
        p = subprocess.run(
            ["git", *args], cwd=root, capture_output=True, text=True, check=False
        )
    except FileNotFoundError:
        return 127, ""
    return p.returncode, (p.stdout or "").strip()


def is_repo(root: Path) -> bool:
    rc, _ = git(root, "rev-parse", "--is-inside-work-tree")
    return rc == 0


def porcelain(root: Path) -> list[tuple[str, str]]:
    rc, out = git(root, "status", "--porcelain=v1", "-z", "--untracked-files=all")
    if rc != 0 or not out:
        return []
    entries: list[tuple[str, str]] = []
    for rec in out.split("\0"):
        if len(rec) < 4:
            continue
        entries.append((rec[:2], rec[3:]))
    return entries


def last_commit_epoch(root: Path, path: str | None = None) -> int | None:
    args = ["log", "-1", "--format=%ct"]
    if path:
        args += ["--", path]
    rc, out = git(root, *args)
    if rc != 0 or not out.isdigit():
        return None
    return int(out)


def code_dirs(root: Path) -> list[str]:
    result = []
    for child in sorted(root.iterdir()):
        if child.name in IGNORED_TOP or child.name.startswith("."):
            continue
        if child.is_dir():
            result.append(child.name)
    return result


def drift_report(root: Path) -> dict:
    docs_ts = last_commit_epoch(root, "docs")
    rc, head_files = git(root, "show", "--pretty=format:", "--name-only", "HEAD")
    head_files = head_files.splitlines() if rc == 0 else []
    last_commit_code_only = bool(head_files) and not any(f.startswith("docs/") for f in head_files)
    items = []
    for d in code_dirs(root):
        code_ts = last_commit_epoch(root, d)
        if code_ts is None:
            continue
        same_second = (
            docs_ts is not None and code_ts == docs_ts and last_commit_code_only
            and any(f.startswith(d + "/") for f in head_files)
        )
        stale = docs_ts is None or code_ts > docs_ts or same_second
        items.append(
            {
                "dir": d,
                "last_commit": datetime.fromtimestamp(code_ts, tz=timezone.utc).strftime("%Y-%m-%d")
                if code_ts else None,
                "docs_behind": stale,
            }
        )
    return {
        "docs_last_commit": datetime.fromtimestamp(docs_ts, tz=timezone.utc).strftime("%Y-%m-%d")
        if docs_ts else None,
        "areas": items,
        "risks": [x["dir"] for x in items if x["docs_behind"]],
    }


def infer_type(files: list[str]) -> str:
    if all(f.startswith("docs/") or f == "mkdocs.yml" for f in files) and files:
        return "docs"
    if any(f.startswith("tests/") or f.endswith(("_test.py", ".test.ts", ".spec.ts")) for f in files):
        return "test"
    if any(f.startswith((".github/", "Makefile", "requirements")) or f.endswith((".yml", ".yaml")) for f in files):
        return "chore" if not any(f.startswith("docs/") for f in files) else "docs"
    if any(f.startswith(("skills/", "src/")) for f in files):
        return "feat"
    return "chore"


def infer_scope(files: list[str]) -> str:
    if not files:
        return "docs"
    first = files[0]
    if first.startswith("docs/usage/"):
        return "usage"
    if first.startswith("docs/dev/specs/"):
        return "specs"
    if first.startswith("docs/dev/modules/"):
        return "modules"
    if first.startswith("docs/dev/adr/"):
        return "adr"
    if first.startswith("docs/"):
        return "docs"
    if first.startswith("skills/"):
        return "skill"
    if first.startswith(".github/"):
        return "ci"
    return Path(first).parts[0] if len(Path(first).parts) > 1 else "repo"


def status_report(root: Path) -> dict:
    if not is_repo(root):
        return {"is_repo": False, "message": "当前目录不是 Git 仓库，跳过 Git 诊断。"}
    rc, branch = git(root, "branch", "--show-current")
    branch = branch if rc == 0 and branch else "(detached)"
    entries = porcelain(root)
    files = [f for _, f in entries]
    staged = [f for code, f in entries if code[0] in ("A", "M", "D", "R", "C")]
    unstaged = [f for code, f in entries if code[1] in ("M", "D", "R", "C")]
    untracked = [f for code, f in entries if code == "??"]
    sensitive = [f for f in files if any(s in Path(f).name.lower() for s in SENSITIVE)]

    rc, ahead_behind = git(root, "rev-list", "--left-right", "--count", "@{u}...HEAD")
    upstream = None
    if rc == 0:
        behind, ahead = ahead_behind.split()
        upstream = {"ahead": int(ahead), "behind": int(behind)}

    dr = drift_report(root)
    commit_type = infer_type(files)
    commit_scope = infer_scope(files)
    subject = {
        "docs": "更新文档与站点导航",
        "feat": "新增能力并同步文档",
        "fix": "修复缺陷并同步模块文档",
        "chore": "更新构建与配置",
        "test": "补充测试",
    }.get(commit_type, "更新项目")
    suggested = None if not entries else f"{commit_type}({commit_scope}): {subject}"

    return {
        "is_repo": True,
        "root": str(root),
        "branch": branch,
        "upstream": upstream,
        "clean": not entries,
        "changes": {
            "staged": staged,
            "unstaged": unstaged,
            "untracked": untracked,
            "total": len(entries),
        },
        "sensitive_files": sensitive,
        "drift": dr,
        "suggested_commit": suggested,
        "checklist": [
            "python3 skills/doc-driven-workflow/scripts/doc_lint.py",
            "make build    # 本地严格校验，不产出 site/",
            "git add <文档 + 实现 + 测试>",
            "# 提交与 push 需用户显式确认",
        ],
    }


def print_status(rep: dict) -> None:
    if not rep["is_repo"]:
        print(rep["message"])
        return
    print(f"分支: {rep['branch']}")
    if rep["upstream"]:
        u = rep["upstream"]
        print(f"与上游差异: ahead {u['ahead']}, behind {u['behind']}")
    ch = rep["changes"]
    desc = "干净" if rep["clean"] else f"{ch['total']} 项变更"
    print(f"工作区: {desc}")
    if not rep["clean"]:
        for label, key in (("已暂存", "staged"), ("未暂存", "unstaged"), ("未跟踪", "untracked")):
            if ch[key]:
                print(f"  {label}:")
                for f in ch[key]:
                    print(f"    - {f}")
    if rep["sensitive_files"]:
        print("⚠️  检测到疑似敏感文件，提交前务必确认：")
        for f in rep["sensitive_files"]:
            print(f"    - {f}")
    dr = rep["drift"]
    if dr["risks"]:
        print("⚠️  文档漂移风险（代码提交晚于 docs/）：" + ", ".join(dr["risks"]))
        print("    建议运行 git_manager.py drift 查看细节并同步模块文档。")
    if rep["suggested_commit"]:
        print(f"建议提交信息: {rep['suggested_commit']}")
        print("提交前校验: " + " | ".join(rep["checklist"]))
    else:
        print("建议提交信息: 无（工作区干净）")


def print_drift(dr: dict) -> None:
    print(f"docs/ 最近提交: {dr['docs_last_commit'] or '无'}")
    for area in dr["areas"]:
        flag = "⚠️ 文档落后" if area["docs_behind"] else "✓ 同步"
        print(f"  {flag}  {area['dir']:<20} {area['last_commit'] or '无'}")
    if dr["risks"]:
        print("\n建议：阅读对应实现变更，补写 docs/dev/modules/ 与 docs/usage/，再运行 doc_lint.py 与 make build。")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--root", type=Path, default=Path.cwd(), help="项目根目录")
    ap.add_argument("--json", action="store_true", help="以 JSON 输出")
    sub = ap.add_subparsers(dest="cmd", required=True)
    for cmd_name, help_text in (
        ("status", "工作区状态、漂移风险与提交建议"),
        ("drift", "文档与实现漂移分析"),
        ("suggest", "生成 Conventional Commits 提交信息"),
    ):
        p = sub.add_parser(cmd_name, help=help_text)
        p.add_argument("--root", type=Path, default=argparse.SUPPRESS, help="项目根目录")
        p.add_argument("--json", action="store_true", default=argparse.SUPPRESS, help="以 JSON 输出")
        if cmd_name == "suggest":
            p.add_argument("--type", default=None, help="覆盖提交类型")
            p.add_argument("--scope", default=None, help="覆盖 scope")
    args = ap.parse_args()

    root = args.root.resolve()
    if args.cmd == "drift":
        dr = drift_report(root)
        if args.json:
            print(json.dumps(dr, ensure_ascii=False, indent=2))
        else:
            print_drift(dr)
        return 0

    rep = status_report(root)
    if args.cmd == "suggest":
        files = [f for _, f in porcelain(root)]
        if not files and not args.type and not args.scope:
            out = {"suggested_commit": None, "message": "工作区干净，无需提交"}
            print(json.dumps(out, ensure_ascii=False) if args.json else out["message"])
            return 0
        msg = f"{args.type or infer_type(files)}({args.scope or infer_scope(files)}): 更新内容并同步文档"
        print(json.dumps({"suggested_commit": msg}, ensure_ascii=False) if args.json else msg)
        return 0

    if args.json:
        print(json.dumps(rep, ensure_ascii=False, indent=2))
    else:
        print_status(rep)
    return 0


if __name__ == "__main__":
    sys.exit(main())
