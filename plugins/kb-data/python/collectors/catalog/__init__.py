"""商品目录数据源适配器包（通用框架 + 垂直包）。

- base.py：CatalogSource 基类，定义接入契约
- registry.py：内置源注册表（legacy config/catalog-sources.json 可覆盖）
- flowcard.py：流量卡推广目录垂直实现（平台配置已内联）

编排层只 import 本包，不 import 具体源。
"""
from .base import CatalogError, CatalogSource
from .registry import (
    MissingEnvError, UnknownSourceError, default_source, expand_env,
    get_source, list_sources, load_config,
)

__all__ = [
    "CatalogError", "CatalogSource", "MissingEnvError", "UnknownSourceError",
    "expand_env", "get_source", "list_sources", "default_source", "load_config",
]
