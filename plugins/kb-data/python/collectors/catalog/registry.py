"""数据源注册表与工厂。源清单内置在脚本中；legacy config/*.json 仍可覆盖。

未知源显式报错，不静默降级；adapter 模块名只允许小写字母/数字/下划线且必须位于
catalog 包内，避免配置注入任意模块。新增品类 = 加一个 catalog/<name>.py +
在 STATIC_SOURCES 注册一行，流水线代码零改动。
"""
from __future__ import annotations

import importlib
import os
import re
import sys
from pathlib import Path
from typing import Any

SCRIPTS = Path(__file__).resolve().parent.parent
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))

from paths import config_path  # noqa: E402

from ._io import load_json  # noqa: E402

from .base import CatalogError, CatalogSource  # noqa: E402

_ADAPTER_RE = re.compile(r"^[a-z][a-z0-9_]{0,31}$")

# 内置源注册：每个平台的配置常量已内联到自己的 adapter 脚本。
STATIC_SOURCES: dict[str, dict[str, Any]] = {
    "flowcard": {
        "adapter": "flowcard",
        "enabled": True,
        "ingest": {"tagLimit": 8, "hot": 0, "summaryMin": 10, "summaryMax": 200},
    },
    "haoka87": {"adapter": "haoka87", "enabled": True},
    "haomifi": {"adapter": "haomifi", "enabled": True},
    "kakatx": {"adapter": "kakatx", "enabled": True},
    "lm3": {"adapter": "lm3", "enabled": True},
    "xv1": {"adapter": "xv1", "enabled": True},
}
DEFAULT_SOURCE = "flowcard"


class UnknownSourceError(CatalogError):
    """请求了未注册的数据源。"""


class MissingEnvError(CatalogError):
    """配置引用了未注入的环境变量；显式阻断，不用空串静默请求。"""


_ENV_RE = re.compile(r"^\$\{ENV:([A-Z][A-Z0-9_]*)\}$")


def expand_env(value: Any) -> Any:
    """递归展开配置里的 ${ENV:NAME} 占位符；缺失变量显式报错。

    只认完整占位符（不做字符串内插），避免把密钥拼进 URL 后出现在日志里。
    """
    if isinstance(value, str):
        match = _ENV_RE.fullmatch(value.strip())
        if match:
            name = match.group(1)
            if name not in os.environ or not os.environ[name]:
                raise MissingEnvError(f"缺少环境变量：{name}")
            return os.environ[name]
        return value
    if isinstance(value, dict):
        return {k: expand_env(v) for k, v in value.items()}
    if isinstance(value, list):
        return [expand_env(x) for x in value]
    return value


def load_config(root: Any) -> dict:
    """源清单：内置注册为准；legacy 根存在 config/catalog-sources.json 时覆盖。"""
    path = config_path("catalog-sources.json", root)
    doc = load_json(path, {}) if path.exists() else None
    if isinstance(doc, dict) and isinstance(doc.get("sources"), dict) and doc["sources"]:
        return doc
    return {
        "schema": "catalog-sources/v1",
        "default": DEFAULT_SOURCE,
        "sources": {k: dict(v) for k, v in STATIC_SOURCES.items()},
    }


def list_sources(root: Any, *, kind: str | None = None) -> list[str]:
    """已注册源名（排序）；kind 给定时只列该类型，缺省 kind=catalog。"""
    sources = load_config(root).get("sources") or {}
    names: list[str] = []
    for name, entry in sources.items():
        item = entry if isinstance(entry, dict) else {}
        if kind is None or str(item.get("kind", "catalog")) == str(kind):
            names.append(str(name))
    return sorted(names)


def get_source(name: str, root: Any, config: dict | None = None) -> CatalogSource:
    """按名称加载源实例。config 显式覆盖；否则用 adapter 内置配置。"""
    key = str(name or "").strip()
    sources = load_config(root).get("sources") or {}
    entry = sources.get(key)
    if not isinstance(entry, dict):
        raise UnknownSourceError(
            f"未知数据源：{key or '<空>'}（可选：{', '.join(list_sources(root)) or '无'}）"
        )
    adapter = str(entry.get("adapter") or "").strip()
    if not _ADAPTER_RE.fullmatch(adapter):
        raise CatalogError(f"数据源 {key} 的 adapter 名非法：{adapter!r}")
    try:
        module = importlib.import_module(f"catalog.{adapter}")
    except ImportError as exc:
        raise CatalogError(f"数据源 {key} 的 adapter 模块不可加载：catalog.{adapter}") from exc
    cls = getattr(module, "SOURCE_CLASS", None)
    if not isinstance(cls, type) or not issubclass(cls, CatalogSource):
        raise CatalogError(f"数据源 {key} 的 adapter 未导出 SOURCE_CLASS（CatalogSource 子类）")
    cfg = dict(config or {})
    if not cfg:
        config_file = str(entry.get("configFile") or "").strip()
        if config_file:
            path = config_path(config_file, root) if "/" not in config_file else Path(root) / config_file
            cfg = load_json(path, {}) or {} if Path(path).exists() else {}
        elif isinstance(entry.get("options"), dict):
            cfg = dict(entry["options"])
        else:
            cfg = dict(getattr(module, "DEFAULT_CONFIG", {}) or {})
    return cls(expand_env(cfg))


def default_source(root: Any) -> str | None:
    """默认源名；内置默认 flowcard，legacy 配置可覆盖。"""
    value = load_config(root).get("default")
    return str(value) if value else None


__all__ = [
    "CatalogError", "CatalogSource", "UnknownSourceError", "MissingEnvError",
    "STATIC_SOURCES", "load_config", "list_sources", "get_source", "default_source", "expand_env",
]
