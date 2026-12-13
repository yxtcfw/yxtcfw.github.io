"""数据层插件双根路径解析。

源根（source root）：插件内的脚本、config、data 真源；只读为默认，写真源命令也落这里。
输出根（output root）：站点根，存放 data/index、data/export、data/knowledge、
data/manifest.json 与 data/content 等派生产物；前端专用 knowledge-bodies 已移除。

兼容口径：测试夹具在临时根下同时造 config/ 与 data/，该根视为 legacy 源根；
生产站点根已无 config/，默认落到插件 data-source。可用 KB_DATA_SOURCE_ROOT 或
--source-root 显式覆盖源根。所有解析都只在本机路径内进行，零网络。
"""
from __future__ import annotations

import argparse
import os
from pathlib import Path

PYTHON_ROOT = Path(__file__).resolve().parent
PLUGIN_ROOT = PYTHON_ROOT.parent
SOURCE_DATA_ROOT = PLUGIN_ROOT / "data-source"
CONFIG_ROOT = PLUGIN_ROOT / "config"
DEFAULT_OUTPUT_ROOT = Path(os.environ.get("KB_PROJECT_ROOT") or Path.cwd()).resolve()


def resolve_output_root(root: object | None = None) -> Path:
    """站点输出根：显式参数 > KB_PROJECT_ROOT > cwd。"""
    if root is not None:
        return Path(root).resolve()
    env = os.environ.get("KB_PROJECT_ROOT")
    return Path(env).resolve() if env else Path.cwd().resolve()


def _is_legacy_source_root(candidate: Path) -> bool:
    """测试夹具/旧布局标志：只认真源文件形态，不把派生产物目录误判为真源。"""
    return (
        (candidate / "config").is_dir()
        or (candidate / "data" / "entries").is_dir()
        or (candidate / "data" / "knowledge-source").is_dir()
        or (candidate / "data" / "faqs.json").exists()
        or (candidate / "data" / "schema" / "field-registry.json").exists()
    )


def resolve_source_root(root: object | None = None,
                        source_root: object | None = None) -> Path:
    """真源根：显式参数 > KB_DATA_SOURCE_ROOT > legacy 根 > 插件 data-source。"""
    if source_root is not None:
        return Path(source_root).resolve()
    env = os.environ.get("KB_DATA_SOURCE_ROOT")
    if env:
        return Path(env).resolve()
    candidate = resolve_output_root(root)
    if _is_legacy_source_root(candidate):
        return candidate
    return SOURCE_DATA_ROOT


def resolve_config_root(root: object | None = None,
                        source_root: object | None = None) -> Path:
    """配置根：插件配置目录，或 legacy 根的 config/。"""
    source = resolve_source_root(root, source_root)
    if source == SOURCE_DATA_ROOT and source_root is None and not os.environ.get("KB_DATA_SOURCE_ROOT"):
        return CONFIG_ROOT
    nested = source / "config"
    if nested.is_dir():
        return nested
    sibling = source.parent / "config"
    if sibling.is_dir():
        return sibling
    return nested


def source_data_path(rel: str, root: object | None = None,
                     source_root: object | None = None) -> Path:
    """真源数据路径。rel 不带 data/ 前缀，例如 entries / faqs.json。"""
    base = resolve_source_root(root, source_root)
    legacy_data = base / "data"
    return (legacy_data if legacy_data.is_dir() else base) / rel


def output_data_path(rel: str, root: object | None = None) -> Path:
    """派生产物路径。rel 不带 data/ 前缀，例如 index/records.json。"""
    return resolve_output_root(root) / "data" / rel


def config_path(name: str, root: object | None = None,
                source_root: object | None = None) -> Path:
    return resolve_config_root(root, source_root) / name


def shard_path(rel: str, root: object | None = None,
               source_root: object | None = None) -> Path:
    """manifest 分片路径 → 实际落盘路径。

    manifest 对外路径保持 data/... 不变；entries 是真源，落插件 data-source，
    其余产物落站点输出根。legacy 根下两者本就同址。
    """
    value = str(rel).replace("\\", "/").strip().lstrip("/")
    parts = value.split("/")
    if parts[0] != "data":
        return resolve_output_root(root) / value
    rel_inside = "/".join(parts[1:])
    if parts[1:2] in (["entries"], ["faqs.json"], ["knowledge-source"]):
        return source_data_path(rel_inside, root, source_root)
    return output_data_path(rel_inside, root)


def add_source_root_arg(parser: argparse.ArgumentParser) -> None:
    """统一给数据脚本加 --source-root；不传时按双根规则自动解析。"""
    parser.add_argument(
        "--source-root",
        default=None,
        help="显式指定数据真源根（默认插件 data-source 或 legacy 根）",
    )


def source_root_from_args(args: argparse.Namespace,
                          root: object | None = None) -> Path:
    """从 argparse 结果解析真源根，供各脚本 main 统一调用。"""
    return resolve_source_root(root, getattr(args, "source_root", None))
