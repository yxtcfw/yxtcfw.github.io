#!/usr/bin/env python3
"""Export this Skill itself for reuse, distribution, or project-specific renaming.

Modes (mutually exclusive unless noted):
    --to TARGET_PROJECT      Export to TARGET_PROJECT/skills/<name>/
    --archive OUT.zip        Pack a standard Agent Skills zip rooted at <name>/
    (default)                Write dist/<name>.zip into the source project

Options:
    --name NEW_NAME          Rename the skill (directory + SKILL.md name + references)
    --project-name NAME      Display name used when exporting --with-scaffold
    --with-scaffold          Also copy AGENTS.md, docs/, mkdocs.yml, workflow, Makefile, etc.
    --force                  Allow overwriting existing files
    --dry-run                Print the plan without writing anything
    --root PATH              Source project root (auto-detected by default)

Usage:
    python3 skills/doc-driven-workflow/scripts/export_skill.py
    python3 skills/doc-driven-workflow/scripts/export_skill.py --to /path/to/project --name myproj-doc-driven-workflow --with-scaffold
    python3 skills/doc-driven-workflow/scripts/export_skill.py --archive /tmp/skill.zip --dry-run
"""

from __future__ import annotations

import argparse
import re
import shutil
import sys
import zipfile
from pathlib import Path

SKIP_NAMES = {"__pycache__", ".DS_Store", ".git"}
TEXT_SUFFIXES = {".md", ".py", ".yml", ".yaml", ".txt", ".sh", ".json", ".toml", ".cfg"}
SCAFFOLD_FILES = [
    "AGENTS.md", "README.md", "Makefile", "mkdocs.yml",
    "requirements-docs.txt", ".gitignore",
]
SCAFFOLD_DIRS = ["docs", ".github"]


def detect_root() -> Path:
    # .../skills/doc-driven-workflow/scripts/export_skill.py -> parents[3] = project root
    return Path(__file__).resolve().parents[3]


def read_skill_name(skill_dir: Path) -> str:
    m = re.match(r"^---\n(.*?)\n---\n", (skill_dir / "SKILL.md").read_text(encoding="utf-8"), re.DOTALL)
    if m:
        for line in m.group(1).splitlines():
            if line.startswith("name:"):
                return line.partition(":")[2].strip().strip("\"'")
    return skill_dir.name


def iter_skill_files(skill_dir: Path):
    for p in sorted(skill_dir.rglob("*")):
        if not p.is_file():
            continue
        if any(part in SKIP_NAMES for part in p.relative_to(skill_dir).parts):
            continue
        if p.suffix in {".pyc", ".pyo"}:
            continue
        yield p


def transform(text: str, old_skill: str, new_skill: str, old_project: str, new_project: str) -> str:
    if old_skill and new_skill and old_skill != new_skill:
        text = text.replace(old_skill, new_skill)
    if old_project and new_project and old_project != new_project:
        text = text.replace(old_project, new_project)
    return text


def build_plan(args, root: Path, src_skill: Path) -> tuple[list[tuple[Path, Path, bytes]], Path | None, str]:
    """Return [(source, dest_rel, content_bytes)], optional zip path, final skill name."""
    old_skill = src_skill.name
    new_skill = args.name or old_skill
    old_project = "文档驱动工作流"
    new_project = args.project_name or old_project

    if args.to:
        target = args.to.resolve()
        zip_path = None
    else:
        zip_path = Path(args.archive).resolve() if args.archive else (root / "dist" / f"{new_skill}.zip")
        target = None

    # Guard against recursive export into the source skill directory
    for guard in (target, zip_path):
        if guard is not None:
            try:
                guard.relative_to(src_skill)
            except ValueError:
                pass
            else:
                raise ValueError(f"拒绝导出到源 Skill 目录内部（会造成递归）：{guard}")

    skill_prefix = (Path("skills") / new_skill) if target is not None else Path(new_skill)
    plan: list[tuple[Path, Path, bytes]] = []
    for p in iter_skill_files(src_skill):
        rel = p.relative_to(src_skill)
        dest_rel = skill_prefix / rel
        raw = p.read_bytes()
        if p.suffix in TEXT_SUFFIXES:
            text = raw.decode("utf-8")
            text = transform(text, old_skill, new_skill, old_project, new_project)
            raw = text.encode("utf-8")
        plan.append((p, dest_rel, raw))

    if args.with_scaffold and target is not None:
        for name in SCAFFOLD_FILES:
            src = root / name
            if src.is_file():
                raw = src.read_bytes()
                if src.suffix in TEXT_SUFFIXES or src.suffix == "":
                    raw = transform(raw.decode("utf-8"), old_skill, new_skill, old_project, new_project).encode("utf-8")
                plan.append((src, Path(name), raw))
        for dname in SCAFFOLD_DIRS:
            src_dir = root / dname
            if not src_dir.is_dir():
                continue
            for p in sorted(src_dir.rglob("*")):
                if not p.is_file() or any(part in SKIP_NAMES for part in p.relative_to(src_dir).parts):
                    continue
                rel = p.relative_to(root)
                raw = p.read_bytes()
                if p.suffix in TEXT_SUFFIXES:
                    raw = transform(raw.decode("utf-8"), old_skill, new_skill, old_project, new_project).encode("utf-8")
                plan.append((p, rel, raw))

    return plan, zip_path, new_skill


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--root", type=Path, default=detect_root(), help="源项目根目录")
    ap.add_argument("--to", type=Path, default=None, help="导出到目标项目根目录")
    ap.add_argument("--archive", type=Path, default=None, help="输出 zip 路径")
    ap.add_argument("--name", default=None, help="新 Skill 名称（目录名与 SKILL.md name 同步）")
    ap.add_argument("--project-name", default=None, help="连带导出骨架时的项目显示名")
    ap.add_argument("--with-scaffold", action="store_true", help="连带导出 AGENTS.md、docs/ 等骨架")
    ap.add_argument("--force", action="store_true", help="允许覆盖既有文件")
    ap.add_argument("--dry-run", action="store_true", help="仅打印导出计划")
    args = ap.parse_args()

    root = args.root.resolve()
    skills_root = root / "skills"
    candidates = sorted(p for p in skills_root.glob("*") if p.is_dir() and (p / "SKILL.md").is_file()) if skills_root.is_dir() else []
    preferred = skills_root / "doc-driven-workflow"
    src_skill = preferred if preferred in candidates else (candidates[0] if candidates else preferred)
    if not (src_skill / "SKILL.md").is_file():
        print(f"ERROR: 未找到源 Skill：{src_skill}", file=sys.stderr)
        return 1
    if args.with_scaffold and args.to is None:
        print("ERROR: --with-scaffold 只能与 --to 一起使用", file=sys.stderr)
        return 1
    if args.to and args.archive:
        print("ERROR: --to 与 --archive 不能同时使用", file=sys.stderr)
        return 1

    try:
        plan, zip_path, new_skill = build_plan(args, root, src_skill)
    except ValueError as e:
        print(f"ERROR: {e}", file=sys.stderr)
        return 1

    conflicts: list[Path] = []
    if args.to is not None and not args.force:
        for _, dest_rel, _ in plan:
            if (args.to.resolve() / dest_rel).exists():
                conflicts.append(dest_rel)
    if zip_path is not None and zip_path.exists() and not args.force and not args.dry_run:
        conflicts.append(zip_path)

    if conflicts:
        print(f"ERROR: {len(conflicts)} 个目标文件已存在（使用 --force 覆盖）：", file=sys.stderr)
        for c in conflicts[:20]:
            print(f"  - {c}", file=sys.stderr)
        return 1

    mode = "zip" if zip_path is not None else "directory"
    print(f"导出模式: {mode} | Skill 名: {new_skill} | 文件数: {len(plan)}")
    if args.dry_run:
        print("DRY RUN，未写入任何文件：")
        for _, dest_rel, _ in plan:
            print(f"  - {dest_rel}")
        return 0

    if zip_path is not None:
        zip_path.parent.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            for _, dest_rel, raw in plan:
                zf.writestr(str(dest_rel), raw)
        print(f"已导出分发包: {zip_path}")
    else:
        target = args.to.resolve()
        for _, dest_rel, raw in plan:
            dest = target / dest_rel
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(raw)
        print(f"已导出到目标项目: {target / 'skills' / new_skill}")
        if not args.with_scaffold:
            print(f"提示：目标项目还需 AGENTS.md、docs/、mkdocs.yml 与 workflow，加 --with-scaffold 可一并导出。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
