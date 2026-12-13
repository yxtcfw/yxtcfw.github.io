"""本地/CI 一键校验：数据层构建（tests/ 存在时附带 Python 单测）。

Skill 是站点的拓展、独立项目，不在本仓内校验（2026-12-07 用户拍板）。
零第三方依赖；全程只读或不落盘（build 写临时副本，不碰真实 data/）。
退出码：0 全绿；1 有失败项；2 脚本自身异常。
"""
from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

PY = sys.executable


def run_unit_tests(root: Path) -> dict | None:
    if not (root / "tests").is_dir():
        return None
    proc = subprocess.run(
        [PY, "-m", "unittest", "discover", "-s", "tests"],
        cwd=str(root), capture_output=True, text=True,
    )
    tail = (proc.stderr or proc.stdout).strip().splitlines()[-6:]
    return {
        "name": "python-unittest",
        "ok": proc.returncode == 0,
        "exit_code": proc.returncode,
        "tail": tail,
    }


def run_data_build(root: Path) -> dict:
    """在临时副本里跑 build，避免校验污染真实派生数据。"""
    with tempfile.TemporaryDirectory(prefix="kb-verify-build-") as tmp:
        shadow = Path(tmp) / "kb"
        ignore = shutil.ignore_patterns("__pycache__", "*.pyc", "node_modules", "dist", ".astro")
        shutil.copytree(root, shadow, ignore=ignore)
        proc = subprocess.run(
            [PY, str(shadow / "plugins" / "kb-data" / "python" / "build.py"),
             "--root", str(shadow)],
            cwd=str(shadow), capture_output=True, text=True,
        )
        return {
            "name": "data-build",
            "ok": proc.returncode == 0,
            "exit_code": proc.returncode,
            "tail": (proc.stdout or proc.stderr).strip().splitlines()[-4:],
        }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="数据层构建一键校验（tests/ 存在时附带单测）")
    parser.add_argument("--root", default=".", help="项目根目录")
    parser.add_argument("--skip-build", action="store_true", help="跳过数据层构建校验")
    args = parser.parse_args(argv)
    root = Path(args.root).resolve()

    checks: list[dict] = []
    unit_check = run_unit_tests(root)
    if unit_check is not None:
        checks.append(unit_check)
    if not args.skip_build:
        checks.append(run_data_build(root))

    report = {
        "status": "pass" if all(c["ok"] for c in checks) else "fail",
        "checks": checks,
    }
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0 if report["status"] == "pass" else 1


if __name__ == "__main__":
    raise SystemExit(main())
