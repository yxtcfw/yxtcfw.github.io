"""数据采集与处理统一入口：一个脚本承载全部采集适配与数据处理阶段。

设计口径：
- 平台采集：6 个平台的接口配置已内联到各自 catalog/<platform>.py，源注册内置在 registry.py。
- 数据处理：原 11 个处理脚本合并为本文件，以子命令暴露；函数按阶段加前缀，避免碰撞。
- 配置：config/*.json 已从插件移除；legacy 临时根仍可通过 config/*.json 覆盖，兼容既有夹具。
- 纪律：默认 dry-run 零写盘零网络；显式 --apply / --network 才落盘或请求。

子命令：ingest-entries / ingest-details / classify-regions / classify-deny-regions /
add-region-to-titles / rewrite-titles / write-region-fields / normalize-multisource /
ingest-knowledge / knowledge-source / faq-to-knowledge
"""
from __future__ import annotations

import argparse
import hashlib
import inspect
import json
import os
import re
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from typing import Any, Callable

# 允许脚本直接执行（python plugins/kb-data/python/process.py <子命令>），无需外部 PYTHONPATH。
PYTHON_ROOT = Path(__file__).resolve().parent
for _candidate in (PYTHON_ROOT, PYTHON_ROOT / "collectors"):
    if str(_candidate) not in sys.path:
        sys.path.insert(0, str(_candidate))

import catalog
import regions
from catalog import flowcard
from catalog._common import SPEC_KEYS, text_value
from catalog.base import _network_http
from catalog.flowcard import url_key
from paths import (
    add_source_root_arg,
    config_path,
    output_data_path,
    resolve_source_root,
    source_data_path,
    source_root_from_args,
)


# ---------------------------------------------------------------- 公共 I/O helper

def load_json(path: Path, default: Any = None) -> Any:
    try:
        with open(path, "r", encoding="utf-8") as handle:
            return json.load(handle)
    except (FileNotFoundError, OSError, json.JSONDecodeError):
        return default


def atomic_write_json(path: Path, doc: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=str(path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(doc, handle, ensure_ascii=False, indent=2)
            handle.write("\n")
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


def atomic_write_text(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=str(path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            handle.write(text)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


def entry_shards(root: Path, source_root: Path | None = None) -> list[Path]:
    return sorted(source_data_path("entries", root, source_root).glob("*.json"))


# ================================================================ ingest_entries

import argparse
import hashlib
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

from paths import add_source_root_arg, config_path, source_data_path, source_root_from_args

ingest_SCRIPTS = Path(__file__).resolve().parent
if str(ingest_SCRIPTS) not in sys.path:
    sys.path.insert(0, str(ingest_SCRIPTS))
ingest_COLLECTORS = ingest_SCRIPTS / "collectors"
if str(ingest_COLLECTORS) not in sys.path:
    sys.path.insert(0, str(ingest_COLLECTORS))

# 统一走 catalog.* 命名空间：registry 用 importlib("catalog.<adapter>") 加载，
# 若同时存在 collectors.catalog 与 catalog 两份包，CatalogSource 类身份会分裂。
import catalog  # noqa: E402
from catalog._common import text_value  # noqa: E402
from catalog.flowcard import url_key  # noqa: E402

ingest_ID_RE = re.compile(r"^ent-[0-9]{8}-[0-9a-f]{6}$")
ingest_DEFAULT_TAG_LIMIT = 8
ingest_DEFAULT_HOT = 0
ingest_DEFAULT_SUMMARY_MIN = 10
ingest_DEFAULT_SUMMARY_MAX = 200
ingest_NO_NETWORK_ERROR = "未注入 http_fn 且 network 未启用"


class ingest_IngestError(RuntimeError):
    """入库前置条件不满足，显式阻断，不静默降级。"""


def ingest_utc_now() -> datetime:
    return datetime.now(timezone.utc)


def ingest_iso_z(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")






def ingest_enabled_sources(root: Path) -> list[tuple[str, dict]]:
    """返回 (源名, 注册项)：仅 kind=catalog（缺省）且 enabled=true。

    kind=standalone 的独立数据集即使 enabled=true 也不进条目入库，
    避免被误当流量卡目录源 fetch_list。
    """
    doc = catalog.load_config(root)
    sources = doc.get("sources") or {}
    result: list[tuple[str, dict]] = []
    for name in sorted(sources):
        entry = sources[name] if isinstance(sources[name], dict) else {}
        if str(entry.get("kind", "catalog")) != "catalog":
            continue
        if entry.get("enabled") is True:
            result.append((str(name), entry))
    return result


def ingest_stable_id(nav_id: str, collected_at: datetime) -> str:
    """ent-YYYYMMDD-6hex：hash 只吃来源 navId，跨天重采 id 稳定。"""
    day = collected_at.astimezone(timezone.utc).strftime("%Y%m%d")
    digest = hashlib.sha256(str(nav_id or "").encode("utf-8")).hexdigest()[:6]
    return f"ent-{day}-{digest}"


def ingest_build_summary(raw: str, title: str, *, minimum: int, maximum: int) -> str:
    """摘要补足到 minimum：只拼接已有 title 与来源说明，不编造条目事实；超长截断。"""
    text = text_value(raw)
    title_text = text_value(title)
    if len(text) < minimum and title_text:
        text = f"{title_text}：{text}".strip("：") if text else title_text
    if len(text) < minimum:
        text = f"{text}（采集自公开目录，参数见属性字段）".strip()
    return text[:maximum]


ingest_TAG_BYTE_BUDGET = 60  # UTF-8 字节；站点 taxonomySlug 用 hex 编码，60B→120 hex 字符 < 255 路径上限


def ingest_clamp_tag_bytes(text: str, budget: int = ingest_TAG_BYTE_BUDGET) -> str:
    """按 UTF-8 字节预算截断标签，超限时末尾加省略号，避免 hex 路径超长。

    截断只作用于标签展示文本；地区原文仍在 attributes 与详情正文里，不丢信息。
    """
    value = text_value(text)
    raw = value.encode("utf-8")
    if len(raw) <= budget:
        return value
    cut = raw[:budget - 3].decode("utf-8", errors="ignore").rstrip()
    return f"{cut}…"


def ingest_entry_key(entry: dict) -> str:
    attrs = entry.get("attributes") if isinstance(entry.get("attributes"), dict) else {}
    nav_id = text_value(attrs.get("_sourceNavId"))
    source = text_value(entry.get("source"))
    if nav_id:
        return f"nav:{source}:{nav_id}"
    url = text_value(entry.get("url"))
    return f"url:{source}:{url_key(url)}"


def ingest_nav_to_entry(nav: dict, cfg: dict, registration: dict, *,
                 batch: str, collected_at: datetime) -> dict | None:
    """导航条目 → kb entry。营销话术字段永不进入；品类字段只进 attributes。"""
    if not isinstance(nav, dict):
        return None
    if "_marketing" in nav:
        nav = {k: v for k, v in nav.items() if k != "_marketing"}
    nav_id = text_value(nav.get("navId"))
    title = text_value(nav.get("title"))
    url = text_value(nav.get("url"))
    if not nav_id or not title or not url:
        return None

    ingest_cfg = registration.get("ingest") if isinstance(registration.get("ingest"), dict) else {}
    tag_limit = int(ingest_cfg.get("tagLimit") or ingest_DEFAULT_TAG_LIMIT)
    summary_min = int(ingest_cfg.get("summaryMin") or ingest_DEFAULT_SUMMARY_MIN)
    summary_max = int(ingest_cfg.get("summaryMax") or ingest_DEFAULT_SUMMARY_MAX)
    try:
        hot = int(ingest_cfg.get("hot") if ingest_cfg.get("hot") is not None else ingest_DEFAULT_HOT)
    except (TypeError, ValueError):
        hot = ingest_DEFAULT_HOT

    summary = ingest_build_summary(nav.get("summary"), title, minimum=summary_min, maximum=summary_max)
    if len(summary) < summary_min:
        return None

    # 地区范围由 regionScope/allowRegions 承载；lm3 塞进标签的「可发:/禁发:」
    # 是同一信息的重复表达，且违反前端「不展示禁发地区」口径，入库即过滤。
    tags = [t for t in (ingest_clamp_tag_bytes(x) for x in (nav.get("tags") or []) if text_value(x))
            if t and not t.startswith(("可发:", "禁发:", "推断可发"))][:tag_limit]
    tags = list(dict.fromkeys(tags))
    attributes: dict[str, str] = {
        "_batch": batch,
        "_sourceNavId": nav_id,
    }
    if tags:
        attributes["category"] = tags[0]
    operator = text_value(nav.get("operator"))
    if operator:
        attributes["operator"] = operator
    spec = nav.get("spec") if isinstance(nav.get("spec"), dict) else {}
    for key in sorted(spec):
        value = text_value(spec[key])
        if value:
            attributes[f"spec.{key}"] = value

    return {
        "id": ingest_stable_id(nav_id, collected_at),
        "title": title[:120],
        "tags": tags,
        "summary": summary,
        "cover": "",
        "url": url,
        "source": text_value(nav.get("source")) or "flowcard",
        "published_at": ingest_iso_z(collected_at),
        "hot": max(0, hot),
        "attributes": attributes,
    }


def ingest_existing_entries(root: Path, source_root: Path | None = None) -> list[dict]:
    entries: list[dict] = []
    for path in sorted(source_data_path("entries", root, source_root).glob("*.json")):
        doc = load_json(path, [])
        if isinstance(doc, list):
            entries.extend(x for x in doc if isinstance(x, dict))
    return entries


def ingest_plan_ingest(root: Path, *, source_names: list[str] | None = None,
                http_fn: Callable | None = None, sleep_fn: Callable | None = None,
                now_fn: Callable[[], datetime] | None = None,
                source_root: Path | None = None) -> dict:
    """纯规划：取数 + 映射 + 去重，不写任何文件。"""
    available = dict(ingest_enabled_sources(root))
    if source_names is None:
        names = sorted(available)
    else:
        names = []
        for name in source_names:
            key = str(name).strip()
            if key not in available:
                raise ingest_IngestError(f"数据源未启用或未注册：{key or '<空>'}")
            names.append(key)
    if not names:
        raise ingest_IngestError("无已启用数据源：请检查内置源注册或 --sources")

    now = (now_fn or ingest_utc_now)()
    collected_at = ingest_iso_z(now)
    batch = f"ingest-{now.astimezone(timezone.utc).strftime('%Y%m%d%H%M%S')}"
    known = {ingest_entry_key(x) for x in ingest_existing_entries(root, source_root)}
    seen: set[str] = set()
    planned: list[dict] = []
    report: dict[str, Any] = {
        "mode": "dry-run",
        "status": "pending",
        "collected_at": collected_at,
        "batch": batch,
        "sources": [],
        "added": 0,
        "duplicates": 0,
        "reused": 0,
        "replaced": 0,
        "skipped": 0,
        "errors": [],
    }
    for name in names:
        registration = available[name]
        source = catalog.get_source(name, root)
        cfg = dict(source.config)
        fetched = source.fetch_list(cfg, http_fn=http_fn, sleep_fn=sleep_fn, network=False)
        errors = [str(e) for e in (fetched.get("meta") or {}).get("errors") or []]
        report["errors"].extend(f"{name}: {e}" for e in errors)
        wrapped = [x for x in (fetched.get("items") or []) if isinstance(x, dict)]
        mapped = 0
        for raw in wrapped:
            nav = source.map_item(raw, cfg)
            if nav is None:
                report["skipped"] += 1
                continue
            mapped += 1
            try:
                entry = ingest_nav_to_entry(nav, cfg, registration, batch=batch, collected_at=now)
            except ingest_IngestError:
                raise
            except Exception as exc:
                report["errors"].append(f"{name}: 映射失败 {type(exc).__name__}")
                report["skipped"] += 1
                continue
            if entry is None:
                report["skipped"] += 1
                continue
            key = ingest_entry_key(entry)
            if key in seen:
                report["duplicates"] += 1
                continue
            seen.add(key)
            if key in known:
                report["reused"] += 1
            else:
                report["added"] += 1
            planned.append(entry)
        report["sources"].append({
            "name": name,
            "fetched": len(wrapped),
            "mapped": mapped,
            "errors": len(errors),
        })

    report["planned"] = planned
    report["replaced"] = len(planned)
    no_network = bool(http_fn is None) and all(
        ingest_NO_NETWORK_ERROR in e for e in report["errors"]
    ) and len(report["errors"]) == len(report.get("sources") or [])
    if no_network:
        report["status"] = "no-network"
    elif report["errors"]:
        report["status"] = "partial"
    else:
        report["status"] = "planned"
    replace_eligible = (
        report["status"] == "planned"
        and bool(names)
        and sorted(names) == sorted(available)
    )
    report["replace"] = replace_eligible
    report["replaceScope"] = "all-enabled-sources" if replace_eligible else ""
    report["identityPreserved"] = len(seen & known) if replace_eligible else 0
    return report


def ingest_apply_plan(root: Path, report: dict, source_root: Path | None = None) -> dict:
    """成功全量快照替换 data/entries；不满足替换条件时一律不动旧数据。"""
    planned = report.get("planned") or []
    result: dict[str, Any] = {
        "status": report.get("status"),
        "mode": "applied",
        "added": int(report.get("added") or 0),
        "replaced": len(planned),
        "identityPreserved": 0,
        "removedShards": [],
        "written": "",
        "blockedReason": "",
        "errors": list(report.get("errors") or []),
    }
    if report.get("status") == "no-network":
        result["status"] = "no-network"
        result["blockedReason"] = "无网络，旧数据保持不变"
        return result
    if not report.get("replace"):
        result["status"] = "blocked"
        result["blockedReason"] = (
            "仅全量成功采集全部已启用源才允许快照替换；partial / 子集 / no-network 不动旧数据"
        )
        return result

    existing = ingest_existing_entries(root)
    old_by_key = {ingest_entry_key(x): x for x in existing}
    final: list[dict] = []
    for item in planned:
        if not isinstance(item, dict):
            continue
        copy = dict(item)
        old = old_by_key.get(ingest_entry_key(copy))
        if old:
            if old.get("id"):
                copy["id"] = old["id"]
            if old.get("published_at"):
                copy["published_at"] = old["published_at"]
            result["identityPreserved"] += 1
        final.append(copy)

    collected_at = report.get("collected_at") or ingest_iso_z(ingest_utc_now())
    month = collected_at[:7]
    entries_dir = source_data_path("entries", root, source_root)
    target = entries_dir / f"{month}.json"
    for path in sorted(entries_dir.glob("*.json")):
        if path == target:
            continue
        path.unlink()
        result["removedShards"].append(f"data/entries/{path.name}")
    atomic_write_json(target, final)
    result["written"] = f"data/entries/{target.name}"
    result["replaced"] = len(final)
    result["status"] = "applied" if not result["errors"] else "partial"
    return result


def main_ingest_entries(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="采集条目入库（默认零网络零写盘）")
    parser.add_argument("--root", default=".", help="站点输出根目录")
    add_source_root_arg(parser)
    parser.add_argument("--source", default="", help="源名；不传则处理全部已启用源")
    parser.add_argument("--network", action="store_true", help="允许真实网络；可与 --apply 联用，也可单独做 dry-run")
    parser.add_argument("--apply", action="store_true", help="真实写盘；默认只读 dry-run")
    args = parser.parse_args(argv)

    root = Path(args.root).resolve()
    source_root = source_root_from_args(args, root)
    sources = [s.strip() for s in args.source.split(",") if s.strip()] or None
    http = None
    if args.network:
        from catalog.base import _network_http

        http = _network_http()
    try:
        report = ingest_plan_ingest(root, source_names=sources, http_fn=http, source_root=source_root)
    except Exception as exc:
        print(json.dumps({"status": "error", "reason": str(exc)}, ensure_ascii=False))
        return 2
    if args.apply:
        result = ingest_apply_plan(root, report, source_root)
        report["apply"] = result
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0 if report.get("status") in {"planned", "applied", "no-network"} else 1

# ================================================================ ingest_details

import argparse
import json
import os
import sys
import tempfile
from pathlib import Path
from typing import Any, Callable

from paths import add_source_root_arg, source_data_path, source_root_from_args

details_SCRIPTS = Path(__file__).resolve().parent
if str(details_SCRIPTS) not in sys.path:
    sys.path.insert(0, str(details_SCRIPTS))
details_COLLECTORS = details_SCRIPTS / "collectors"
if str(details_COLLECTORS) not in sys.path:
    sys.path.insert(0, str(details_COLLECTORS))

# 统一走 catalog.* 命名空间，避免 collectors.catalog 与 catalog 双包身份分裂。
import catalog  # noqa: E402
import regions  # noqa: E402
from catalog import flowcard  # noqa: E402
from catalog._common import SPEC_KEYS, text_value  # noqa: E402
from catalog.base import _network_http  # noqa: E402

details_SCHEMA = "kb/api-field-enrichment-v1"
details_NO_NETWORK_REASON = "未注入 http_fn 且 network 未启用"
details_MISSING_API_FIELDS = (
    {"field": "provincialFlow", "reason": "6 个 catalog adapter 均无该结构化字段，API 缺失"},
)
details_DETAIL_FIELDS = (
    ("detail.contractPeriod", "contractPeriod"),
    ("detail.ages", "ages"),
    ("detail.expressMeth", "expressMeth"),
    ("detail.actMeth", "actMeth"),
    ("detail.noCitys", "noCitys"),
)
details_CLEARABLE_FIELDS = frozenset(
    {"operator", *(f"spec.{key}" for key in SPEC_KEYS),
     *(attr for attr, _ in details_DETAIL_FIELDS)}
)








def details_all_entries(root: Path, source_root: Path | None = None) -> list[dict]:
    items: list[dict] = []
    for path in entry_shards(root, source_root):
        doc = load_json(path, [])
        if isinstance(doc, list):
            items.extend(x for x in doc if isinstance(x, dict) and x.get("id"))
    return items


def details_fields_from_nav(nav: dict) -> dict[str, str]:
    """列表 API 映射结果 → 现有字段白名单；无值即省略，不推断不编造。"""
    if not isinstance(nav, dict):
        return {}
    out: dict[str, str] = {}
    operator = text_value(nav.get("operator"))
    if operator:
        out["operator"] = operator
    spec = nav.get("spec") if isinstance(nav.get("spec"), dict) else {}
    for key in SPEC_KEYS:
        if key not in spec:
            continue
        value = text_value(spec[key])
        if value:
            out[f"spec.{key}"] = value
    return out


def details_fields_from_flowcard_detail(response: dict, lexicon: dict | None = None) -> dict[str, str]:
    """flowcard 官方详情 API 响应 → detail.* 现有字段；正文只在内存中，不落盘。"""
    payload = flowcard.parse_detail(response or {})
    if payload is None:
        return {}
    data = payload.get("data") if isinstance(payload.get("data"), dict) else {}
    pack = data.get("pack") if isinstance(data.get("pack"), dict) else {}
    out: dict[str, str] = {}
    for attr, key in details_DETAIL_FIELDS:
        value = flowcard.html_to_text(pack.get(key))
        if value:
            out[attr] = value
    return out


def details_nav_identity(nav: dict) -> tuple[str, str]:
    if not isinstance(nav, dict):
        return "", ""
    return (text_value(nav.get("navId")),
            flowcard.url_key(text_value(nav.get("url"))))


def details_entry_identity(entry: dict) -> tuple[str, str]:
    if not isinstance(entry, dict):
        return "", ""
    attrs = entry.get("attributes") if isinstance(entry.get("attributes"), dict) else {}
    return (text_value(attrs.get("_sourceNavId")),
            flowcard.url_key(text_value(entry.get("url"))))


def details_plan_details(root: Path, *, http_fn: Callable | None = None,
                 post_fn: Callable | None = None, network: bool = False,
                 limit: int = 0, sleep_fn: Callable | None = None,
                 source_factory: Callable | None = None,
                 clear_missing: bool = False,
                 source_root: Path | None = None) -> dict:
    """纯规划：从列表 API 与 flowcard 详情 API 取结构化字段；不写任何文件。"""
    entries = details_all_entries(root, source_root)
    if limit > 0:
        entries = entries[:limit]

    report: dict[str, Any] = {
        "schema": details_SCHEMA,
        "mode": "dry-run",
        "status": "pending",
        "stage": "ingest-api-fields",
        "total": len(entries),
        "sources": [],
        "matched": 0,
        "unchanged": 0,
        "failed": 0,
        "cleared": 0,
        "clearMissing": bool(clear_missing),
        "errors": [],
        "planned": [],
        "missingApiFields": [dict(x) for x in details_MISSING_API_FIELDS],
        "detailApi": {
            "source": "flowcard",
            "enabled": post_fn is not None or network,
            "calls": 0,
            "failed": 0,
            "skipped": 0,
        },
    }
    if http_fn is None and not network:
        report["status"] = "no-network"
        report["reason"] = details_NO_NETWORK_REASON
        return report

    http = http_fn or _network_http()
    sleep = sleep_fn or (lambda ms: None)
    post = post_fn or (flowcard.make_network_post() if network else None)
    api_cfg = dict(flowcard.DEFAULT_CONFIG)
    lexicon = regions.load_lexicon(root)
    available = dict(ingest_entries.enabled_sources(root))
    factory = source_factory or (lambda name: catalog.get_source(name, root))

    by_source: dict[str, list[dict]] = {}
    for entry in entries:
        by_source.setdefault(text_value(entry.get("source")), []).append(entry)

    for name in sorted(set(by_source) & set(available)):
        group = by_source[name]
        source_report: dict[str, Any] = {
            "name": name, "entries": len(group), "fetched": 0, "mapped": 0,
            "matched": 0, "unchanged": 0, "planned": 0, "cleared": 0, "errors": 0,
        }
        try:
            source = factory(name)
        except Exception as exc:
            reason = f"{name}: 数据源实例化失败 {type(exc).__name__}"
            report["errors"].append(reason)
            source_report["errors"] = 1
            report["failed"] += len(group)
            report["sources"].append(source_report)
            continue

        cfg = dict(source.config)
        fetched = source.fetch_list(cfg, http_fn=http, sleep_fn=sleep, network=False) or {}
        meta = fetched.get("meta") if isinstance(fetched.get("meta"), dict) else {}
        fetch_errors = [str(x) for x in (meta.get("errors") or [])]
        for error in fetch_errors:
            report["errors"].append(f"{name}: {error}")
        wrapped = [x for x in (fetched.get("items") or []) if isinstance(x, dict)]
        navs: list[dict] = []
        for raw in wrapped:
            nav = source.map_item(raw, cfg)
            if isinstance(nav, dict):
                navs.append(nav)
        source_report["fetched"] = len(wrapped)
        source_report["mapped"] = len(navs)
        source_report["errors"] = len(fetch_errors)

        by_id: dict[str, dict] = {}
        by_url: dict[str, dict] = {}
        for nav in navs:
            nav_id, url_key = details_nav_identity(nav)
            if nav_id:
                by_id[nav_id] = nav
            if url_key:
                by_url[url_key] = nav

        detail_endpoint = str(api_cfg.get("detailEndpoint") or cfg.get("detailEndpoint") or "")
        detail_timeout = int((api_cfg.get("page") or cfg.get("page") or {}).get("timeoutMs") or 15000)
        detail_rate_ms = int(api_cfg.get("detailRateMs") or cfg.get("detailRateMs") or 0)
        detail_cache: dict[str, dict] = {}
        clearable = set(details_CLEARABLE_FIELDS)
        if name != "flowcard" or post is None:
            clearable.difference_update(attr for attr, _ in details_DETAIL_FIELDS)

        for entry in group:
            entry_id = str(entry.get("id") or "")
            attrs = entry.get("attributes") if isinstance(entry.get("attributes"), dict) else {}
            nav_id, url_key = details_entry_identity(entry)
            nav = by_id.get(nav_id) or by_url.get(url_key)
            if not nav:
                report["failed"] += 1
                report["errors"].append({"id": entry_id, "reason": "列表 API 未匹配到条目"})
                source_report["errors"] += 1
                continue
            report["matched"] += 1
            source_report["matched"] += 1
            fields = details_fields_from_nav(nav)

            if name == "flowcard" and post is not None:
                tk, pro = flowcard.parse_promo_params(text_value(entry.get("url")))
                if not tk or not pro:
                    report["detailApi"]["skipped"] += 1
                elif not detail_endpoint:
                    report["detailApi"]["skipped"] += 1
                else:
                    if pro not in detail_cache:
                        try:
                            detail_cache[pro] = post(
                                detail_endpoint,
                                {"userid": tk, "pudiD": pro},
                                detail_timeout,
                            ) or {}
                        except Exception as exc:
                            detail_cache[pro] = {"__error__": type(exc).__name__}
                        report["detailApi"]["calls"] += 1
                        if detail_rate_ms > 0:
                            sleep(detail_rate_ms)
                    response = detail_cache[pro]
                    if "__error__" in response:
                        report["detailApi"]["failed"] += 1
                    else:
                        fields.update(details_fields_from_flowcard_detail(response, lexicon))

            updates = {key: value for key, value in fields.items() if attrs.get(key) != value}
            cleared = sorted(
                key for key in clearable if clear_missing and key in attrs and key not in fields
            )
            if not updates and not cleared:
                report["unchanged"] += 1
                source_report["unchanged"] += 1
                continue
            report["planned"].append({
                "id": entry_id,
                "title": text_value(entry.get("title")),
                "fields": updates,
                "cleared": cleared,
            })
            report["cleared"] += len(cleared)
            source_report["planned"] += 1
            source_report["cleared"] += len(cleared)

        report["sources"].append(source_report)

    for name in sorted(set(by_source) - set(available)):
        count = len(by_source[name])
        report["failed"] += count
        report["errors"].append(f"{name}: 数据源未启用或未注册（{count} 条）")

    report["status"] = "partial" if report["errors"] else "planned"
    return report


def details_apply_plan(root: Path, report: dict, source_root: Path | None = None) -> dict:
    """把字段补抽结果原子写回条目分片；不写正文、不写详情索引。"""
    planned = report.get("planned") or []
    result: dict[str, Any] = {
        "status": report.get("status"),
        "mode": "applied",
        "planned": len(planned),
        "cleared": sum(len(item.get("cleared") or []) for item in planned),
        "entriesTouched": 0,
        "written": [],
        "errors": list(report.get("errors") or []),
    }
    if report.get("status") == "no-network" or not planned:
        return result

    by_id = {str(item.get("id") or ""): item for item in planned if item.get("id")}
    for path in entry_shards(root, source_root):
        doc = load_json(path, [])
        if not isinstance(doc, list):
            continue
        changed = False
        for entry in doc:
            if not isinstance(entry, dict):
                continue
            item = by_id.get(str(entry.get("id") or ""))
            if not item:
                continue
            attrs = entry.get("attributes") if isinstance(entry.get("attributes"), dict) else {}
            merged = dict(attrs)
            for key in (item.get("cleared") or []):
                merged.pop(key, None)
            for key, value in (item.get("fields") or {}).items():
                merged[key] = str(value)
            if merged == attrs:
                continue
            entry["attributes"] = merged
            changed = True
            result["entriesTouched"] += 1
        if changed:
            atomic_write_json(path, doc)
            result["written"].append(f"data/entries/{path.name}")

    result["status"] = "applied" if not result["errors"] else "partial"
    return result


def main_ingest_details(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="API 结构化字段补抽（默认零网络零写盘，不落正文）")
    parser.add_argument("--root", default=".", help="站点输出根目录")
    add_source_root_arg(parser)
    parser.add_argument("--network", action="store_true", help="允许真实请求；可与 --apply 联用，也可单独做 dry-run")
    parser.add_argument("--apply", action="store_true", help="真实写盘；默认只读 dry-run")
    parser.add_argument("--limit", type=int, default=0, help="最多处理多少条（0=全部）")
    parser.add_argument("--clear-missing", action="store_true",
                        help="删除本次 API 未返回的既有白名单字段（不碰推断字段）")
    args = parser.parse_args(argv)

    root = Path(args.root).resolve()
    source_root = source_root_from_args(args, root)
    http = _network_http() if args.network else None
    post = flowcard.make_network_post() if args.network else None
    report = details_plan_details(root, http_fn=http, post_fn=post, source_root=source_root,
                          network=args.network, limit=args.limit,
                          clear_missing=args.clear_missing)
    if args.apply:
        report["apply"] = details_apply_plan(root, report, source_root)
    # 报告只露字段名，不含详情正文。
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0 if report.get("status") in {"planned", "applied", "no-network"} else 1

# ================================================================ classify_regions

import argparse
import json
import os
import sys
import tempfile
from pathlib import Path
from typing import Any

from paths import add_source_root_arg, source_data_path, source_root_from_args

region_SCRIPTS = Path(__file__).resolve().parent
if str(region_SCRIPTS) not in sys.path:
    sys.path.insert(0, str(region_SCRIPTS))

import regions  # noqa: E402

region_PREFIX = "regionScope."
region_GENERIC = {"全国", "中国", "地区"}






def region_province_map(cfg: dict) -> dict[str, dict]:
    return {str(p["code"]): p for p in regions._provinces(cfg)}


def region_title_hits(title: str, cfg: dict) -> list[dict]:
    """返回按标题出现顺序排列的 {code,name,scope,matched}；无命中返回空列表。"""
    nav = {"title": title}
    codes = regions.title_region_codes(nav, cfg)
    if not codes:
        return []
    by_code = region_province_map(cfg)
    text = str(title or "")
    hits: list[dict] = []
    for code in codes:
        prov = by_code.get(code)
        if not prov:
            continue
        aliases = [prov.get("name"), prov.get("short")]
        aliases.extend(prov.get("aliases") or [])
        province_alias = ""
        for alias in sorted({str(a).strip() for a in aliases if a}, key=len, reverse=True):
            if len(alias) >= 2 and alias not in region_GENERIC and alias in text:
                province_alias = alias
                break
        # 城市片段：标题出现白名单标记时，城市名优先于省名作为范围证据。
        # 例：「仅发福州/厦门/泉州」「湖北…仅发十堰 宜昌」应标部分城市，
        # 不能因为标题里也有省名就冒充全省可办。
        city_hits: list[tuple[int, str]] = []
        for alias, city_code in (cfg.get("cityToProvince") or {}).items():
            a = str(alias).strip()
            if str(city_code) != code or len(a) < 2:
                continue
            pos = text.find(a)
            if pos >= 0:
                city_hits.append((pos, a))
        city_hits.sort()
        city_names: list[str] = []
        for _, a in city_hits:
            if not any(a in kept for kept in city_names):
                city_names.append(a)
        allow_markers = [str(x).strip() for x in
                         (regions._rules(cfg).get("allowKeywords") or []) if str(x).strip()]
        has_allow_marker = any(marker in text for marker in allow_markers)

        if has_allow_marker and city_names:
            scope, matched = "city", "、".join(city_names)
        elif province_alias:
            scope, matched = "province", province_alias
        elif city_names:
            scope, matched = "city", "、".join(city_names)
        else:
            scope = "province"
            matched = str(prov.get("short") or prov.get("name") or "")
        hits.append({
            "code": code,
            "name": str(prov.get("name") or ""),
            "scope": scope,
            "matched": matched,
        })
    return hits


def region_evidence_titles(entry: dict, attrs: dict) -> list[str]:
    """按来源无关的优先级给出推断用标题，去重且保序。

    1) 原始营销标题（rewrite_titles 保留在 titleOriginal，含城市/仅限等证据）；
    2) 当前标题剥掉地区前缀（无 titleOriginal 的条目，避免省名遮盖城市名）；
    3) 当前标题原文（兜底，兼容任何来源形态）。
    """
    candidates: list[str] = []
    original = str(attrs.get("titleOriginal") or "").strip()
    if original:
        candidates.append(original)
    current = str(entry.get("title") or "")
    prefix = str(attrs.get("regionTitle") or "").strip()
    base = current[len(prefix) + 1:] if prefix and current.startswith(prefix + " ") else current
    candidates.append(base)
    if current != base:
        candidates.append(current)
    return list(dict.fromkeys(candidates))


def region_classify_entry(entry: dict, cfg: dict) -> tuple[dict, bool]:
    """给单条 entry 写地区字段；返回 (新条目, 是否变化)。"""
    if not isinstance(entry, dict):
        return entry, False
    attrs = dict(entry.get("attributes") or {})
    cleaned = {k: v for k, v in attrs.items() if not str(k).startswith(region_PREFIX)}
    hits: list[dict] = []
    for candidate in region_evidence_titles(entry, attrs):
        hits = region_title_hits(candidate, cfg)
        if hits:
            break
    if not hits:
        if cleaned == attrs:
            return entry, False
        return {**entry, "attributes": cleaned}, True

    cleaned[region_PREFIX + "kind"] = "allowlist"
    cleaned[region_PREFIX + "evidence"] = "inferred"
    cleaned[region_PREFIX + "source"] = "title"
    cleaned[region_PREFIX + "codes"] = ",".join(h["code"] for h in hits)
    cleaned[region_PREFIX + "available"] = "、".join(h["name"] for h in hits)
    cleaned[region_PREFIX + "scope"] = "city" if any(h["scope"] == "city" for h in hits) else "province"
    cleaned[region_PREFIX + "matched"] = "、".join(h["matched"] for h in hits)
    changed = cleaned != attrs
    return ({**entry, "attributes": cleaned} if changed else entry), changed


def region_plan(root: Path, source_root: Path | None = None) -> dict:
    cfg = regions.load_region_config(root)
    report: dict[str, Any] = {
        "status": "planned",
        "mode": "dry-run",
        "files": [],
        "classified": 0,
        "changed": 0,
        "skipped": 0,
        "details": [],
    }
    for path in sorted(source_data_path("entries", root, source_root).glob("*.json")):
        doc = load_json(path, None)
        if not isinstance(doc, list):
            report["skipped"] += 1
            continue
        updated: list[dict] = []
        file_changed = False
        for item in doc:
            new_item, changed = region_classify_entry(item, cfg)
            updated.append(new_item)
            file_changed = file_changed or changed
            attrs = new_item.get("attributes") or {}
            if str(attrs.get(region_PREFIX + "evidence") or "") == "inferred":
                report["classified"] += 1
                report["details"].append({
                    "id": new_item.get("id"),
                    "title": new_item.get("title"),
                    "available": attrs.get(region_PREFIX + "available"),
                    "scope": attrs.get(region_PREFIX + "scope"),
                    "matched": attrs.get(region_PREFIX + "matched"),
                })
        if file_changed:
            report["changed"] += 1
            rel = f"data/entries/{path.name}"
            report["files"].append(rel)
            report.setdefault("planned", {})[rel] = updated
    return report


def region_apply_plan(root: Path, report: dict, source_root: Path | None = None) -> dict:
    planned = report.get("planned") or {}
    for rel, doc in planned.items():
        inside = str(rel).replace("\\", "/")
        if inside.startswith("data/"):
            inside = inside[len("data/"):]
        atomic_write_json(source_data_path(inside, root, source_root), doc)
    return {
        "status": "applied" if planned else "unchanged",
        "mode": "applied",
        "written": sorted(planned),
        "changed": len(planned),
    }


def main_classify_regions(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="地区清洗（默认 dry-run，零网络）")
    parser.add_argument("--root", default=".", help="站点输出根目录")
    add_source_root_arg(parser)
    parser.add_argument("--apply", action="store_true", help="真实写盘；默认只读 dry-run")
    args = parser.parse_args(argv)
    root = Path(args.root).resolve()
    source_root = source_root_from_args(args, root)
    report = region_plan(root, source_root)
    if args.apply:
        report["apply"] = region_apply_plan(root, report, source_root)
    report.pop("planned", None)
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0

# ================================================================ classify_deny_regions

import argparse
import json
import os
import sys
import tempfile
from pathlib import Path
from typing import Any

from paths import add_source_root_arg, source_data_path, source_root_from_args

deny_SCRIPTS = Path(__file__).resolve().parent
if str(deny_SCRIPTS) not in sys.path:
    sys.path.insert(0, str(deny_SCRIPTS))

import regions  # noqa: E402

deny_SOURCE_FIELD = "detail.noCitys"
deny_DENY_PREFIX = "denyRegion."
deny_ALLOW_PREFIX = "detailRegion."
deny_ALL_PREFIXES = (deny_DENY_PREFIX, deny_ALLOW_PREFIX)






def deny_province_map(cfg: dict) -> dict[str, dict]:
    return {str(p["code"]): p for p in regions._provinces(cfg)}


def deny_city_label(token: str, prov: dict) -> str:
    """从「河北省承德市」这类片段剥出城市名；整段无法剥则原文保留。"""
    aliases = {str(x).strip() for x in
               [prov.get("name"), prov.get("short"), *(prov.get("aliases") or [])] if x}
    for alias in sorted(aliases, key=len, reverse=True):
        if token.startswith(alias) and len(token) > len(alias):
            return token[len(alias):].strip("，,、 ")
    return token


def deny_classify_entry(entry: dict, cfg: dict, lexicon: dict | None = None) -> tuple[dict, bool, str]:
    """返回 (新条目, 是否变化, 口径 kind)。"""
    if not isinstance(entry, dict):
        return entry, False, "skip"
    attrs = entry.get("attributes") if isinstance(entry.get("attributes"), dict) else {}
    cleaned = {k: v for k, v in attrs.items()
               if not str(k).startswith(deny_ALL_PREFIXES)}
    raw = str(attrs.get(deny_SOURCE_FIELD) or "").strip()
    if not raw:
        return ({**entry, "attributes": cleaned} if cleaned != attrs else entry), cleaned != attrs, "missing"

    statement = regions.parse_region_statement(raw, cfg, lexicon)
    kind = str(statement.get("kind") or "unknown")
    if kind not in {"denylist", "allowlist"}:
        return ({**entry, "attributes": cleaned} if cleaned != attrs else entry), cleaned != attrs, kind

    result = regions.classify_nav({"navId": str(entry.get("id") or "")}, raw, cfg, lexicon)
    codes = list(result.get("denyCodes") or []) if kind == "denylist" else list(result.get("allowCodes") or [])
    partial = [c for c in (result.get("partialCodes") or []) if c not in codes]
    all_codes = codes + partial
    if not all_codes:
        return ({**entry, "attributes": cleaned} if cleaned != attrs else entry), cleaned != attrs, "unmatched"

    by_code = deny_province_map(cfg)
    names: list[str] = []
    city_map: dict[str, str] = {}
    for code in all_codes:
        prov = by_code.get(code)
        if not prov:
            continue
        name = str(prov.get("name") or "")
        if name and name not in names:
            names.append(name)
        cities: list[str] = []
        for detail in result.get("scopeDetails") or []:
            if str(detail.get("code")) != code or detail.get("provinceWide"):
                continue
            label = deny_city_label(str(detail.get("token") or ""), prov)
            if label and label not in cities:
                cities.append(label)
        if cities:
            city_map[name] = "、".join(cities)

    prefix = deny_DENY_PREFIX if kind == "denylist" else deny_ALLOW_PREFIX
    cleaned[prefix + "evidence"] = "observed"
    cleaned[prefix + "source"] = deny_SOURCE_FIELD
    cleaned[prefix + "kind"] = kind
    cleaned[prefix + "codes"] = ",".join(all_codes)
    cleaned[prefix + "names"] = "、".join(names)
    cleaned[prefix + "partialCodes"] = ",".join(partial)
    cleaned[prefix + "cityMap"] = json.dumps(city_map, ensure_ascii=False, sort_keys=True)
    return ({**entry, "attributes": cleaned}), cleaned != attrs, kind


def deny_plan(root: Path, source_root: Path | None = None) -> dict:
    cfg = regions.load_region_config(root)
    if not cfg:
        raise RuntimeError("内置地区字典不可用，拒绝分类")
    lexicon = regions.load_lexicon(root)
    entries: list[dict] = []
    for path in sorted(source_data_path("entries", root, source_root).glob("*.json")):
        doc = load_json(path, [])
        if isinstance(doc, list):
            entries.extend(x for x in doc if isinstance(x, dict))

    report: dict[str, Any] = {
        "stage": "classify-deny-regions",
        "mode": "dry-run",
        "total": len(entries),
        "changed": 0,
        "deny": 0,
        "allow": 0,
        "unknown": 0,
        "missing": 0,
        "unmatched": 0,
        "details": [],
    }
    for entry in entries:
        updated, changed, kind = deny_classify_entry(entry, cfg, lexicon)
        bucket = "deny" if kind == "denylist" else "allow" if kind == "allowlist" else kind
        report[bucket] = report.get(bucket, 0) + 1
        if changed:
            report["changed"] += 1
            report["details"].append({
                "id": entry.get("id"),
                "title": entry.get("title"),
                "kind": kind,
                "names": updated["attributes"].get(
                    (deny_DENY_PREFIX if kind == "denylist" else deny_ALLOW_PREFIX) + "names", ""),
            })
    return report


def deny_apply_plan(root: Path, report: dict, source_root: Path | None = None) -> dict:
    result = {"status": report.get("status"), "mode": "applied", "changed": report.get("changed", 0), "written": []}
    if not report.get("changed"):
        return result
    cfg = regions.load_region_config(root)
    lexicon = regions.load_lexicon(root)
    for path in sorted(source_data_path("entries", root, source_root).glob("*.json")):
        doc = load_json(path, [])
        if not isinstance(doc, list):
            continue
        changed = False
        for index, entry in enumerate(doc):
            updated, did_change, _kind = deny_classify_entry(entry, cfg, lexicon)
            if did_change:
                doc[index] = updated
                changed = True
        if changed:
            atomic_write_json(path, doc)
            result["written"].append(f"data/entries/{path.name}")
    result["status"] = "applied"
    return result


def main_classify_deny_regions(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="详情地区原文分类（默认 dry-run，零网络）")
    parser.add_argument("--root", default=".", help="站点输出根目录")
    add_source_root_arg(parser)
    parser.add_argument("--apply", action="store_true", help="真实写盘；默认只读 dry-run")
    args = parser.parse_args(argv)
    root = Path(args.root).resolve()
    source_root = source_root_from_args(args, root)
    report = deny_plan(root, source_root)
    report["status"] = "planned"
    if args.apply:
        report["apply"] = deny_apply_plan(root, report, source_root)
    report["details"] = report["details"][:20]
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0

# ================================================================ add_region_to_titles

import argparse
import json
import os
import re
import sys
import tempfile
from pathlib import Path
from typing import Any

from paths import add_source_root_arg, source_data_path, source_root_from_args

title_region_SCRIPTS = Path(__file__).resolve().parent
if str(title_region_SCRIPTS) not in sys.path:
    sys.path.insert(0, str(title_region_SCRIPTS))

title_region_REGION_TITLE = "regionTitle"
title_region_ADMIN_SUFFIXES = ("壮族自治区", "回族自治区", "维吾尔自治区", "自治区", "省", "市")








def title_region_short_region(name: str) -> str:
    """省/市名去行政后缀：广西壮族自治区→广西、重庆市→重庆、河北省→河北。"""
    value = str(name or "").strip()
    for suffix in title_region_ADMIN_SUFFIXES:
        if value.endswith(suffix):
            value = value[: -len(suffix)]
            break
    return value.strip()


def title_region_region_prefix(available: str) -> str:
    """regionScope.available 的「、」分隔地区 → 简称前缀；空输入返回空。"""
    parts = [title_region_short_region(x) for x in str(available or "").split("、")]
    return "、".join(x for x in parts if x)


def title_region_rewrite_entry(entry: dict) -> tuple[dict, bool, str]:
    """返回 (新条目, 是否变化, 原因)。"""
    attrs = entry.get("attributes")
    if not isinstance(attrs, dict):
        return entry, False, "无地区字段"
    if str(attrs.get("regionScope.evidence") or "") != "inferred":
        return entry, False, "地区非 inferred"
    prefix = title_region_region_prefix(attrs.get("regionScope.available"))
    if not prefix:
        return entry, False, "地区为空"
    title = str(entry.get("title") or "")
    # 多源标题常自带省名（如「海南电信单宽带…」「福建联通安心卡…」）。
    # 这类标题等价于已带地区，只补标记，不再叠加前缀。
    if title.startswith(prefix) and not title.startswith(prefix + " "):
        cleaned = dict(entry)
        if str(attrs.get(title_region_REGION_TITLE) or "") == prefix:
            return entry, False, "已一致"
        cleaned["attributes"] = {**attrs, title_region_REGION_TITLE: prefix}
        return cleaned, True, "补地区标记"
    cleaned = dict(entry)
    if title.startswith(prefix + " "):
        if str(attrs.get(title_region_REGION_TITLE) or "") == prefix:
            return entry, False, "已一致"
        cleaned["attributes"] = {**attrs, title_region_REGION_TITLE: prefix}
        return cleaned, True, "补地区标记"
    # 标记不能替代标题事实：上游剥前缀后必须补回，否则连跑会丢地区前缀。
    cleaned["attributes"] = {**attrs, title_region_REGION_TITLE: prefix}
    cleaned["title"] = f"{prefix} {title}"
    return cleaned, True, "已加地区"


def title_region_plan(root: Path, source_root: Path | None = None) -> dict:
    report: dict[str, Any] = {
        "mode": "dry-run", "status": "planned", "total": 0,
        "changed": 0, "unchanged": 0, "skipped": 0, "details": [],
    }
    for path in entry_shards(root, source_root):
        doc = load_json(path, [])
        if not isinstance(doc, list):
            continue
        for entry in doc:
            if not isinstance(entry, dict) or not entry.get("id"):
                continue
            report["total"] += 1
            updated, changed, reason = title_region_rewrite_entry(entry)
            if changed:
                report["changed"] += 1
                report["details"].append({"id": entry["id"], "old": entry.get("title"), "new": updated["title"]})
            elif reason == "已一致":
                report["unchanged"] += 1
            else:
                report["skipped"] += 1
    return report


def title_region_apply_plan(root: Path, report: dict, source_root: Path | None = None) -> dict:
    result: dict[str, Any] = {"status": "applied", "shards": [], "entriesTouched": 0}
    wanted = {x["id"] for x in report.get("details", []) if x.get("id")}
    if not wanted:
        return result
    for path in entry_shards(root, source_root):
        doc = load_json(path, [])
        if not isinstance(doc, list):
            continue
        touched = 0
        new_doc = []
        for entry in doc:
            if isinstance(entry, dict) and entry.get("id") in wanted:
                updated, changed, _ = title_region_rewrite_entry(entry)
                if changed:
                    new_doc.append(updated)
                    touched += 1
                    continue
            new_doc.append(entry)
        if touched:
            atomic_write_json(path, new_doc)
            result["shards"].append(path.name)
            result["entriesTouched"] += touched
    return result


def main_add_region_to_titles(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="给带地区信息的条目标题加地区前缀")
    parser.add_argument("--root", required=True, help="站点输出根目录")
    add_source_root_arg(parser)
    parser.add_argument("--apply", action="store_true", help="原子写盘（默认 dry-run）")
    args = parser.parse_args(argv)
    root = Path(args.root).resolve()
    source_root = source_root_from_args(args, root)
    report = title_region_plan(root, source_root)
    if args.apply:
        report["apply"] = title_region_apply_plan(root, report, source_root)
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0

# ================================================================ rewrite_titles

import argparse
import json
import os
import re
import sys
import tempfile
from pathlib import Path
from typing import Any

from paths import add_source_root_arg, source_data_path, source_root_from_args

title_rewrite_SCRIPTS = Path(__file__).resolve().parent
if str(title_rewrite_SCRIPTS) not in sys.path:
    sys.path.insert(0, str(title_rewrite_SCRIPTS))

title_rewrite_TITLE_ORIGINAL = "titleOriginal"
title_rewrite_LABEL_FEE = "月租费用"
title_rewrite_LABEL_FLOW = "通用流量"
title_rewrite_LABEL_TALK = "通话时长"
title_rewrite_MAX_TITLE_CHARS = 40








def title_rewrite_detail_labels(body: str) -> dict[str, str]:
    """从详情正文中抽「标签：值」行；只取每行首个冒号，值去首尾空白。"""
    out: dict[str, str] = {}
    for line in (body or "").splitlines():
        match = re.match(r"^([^：:]{2,12})[：:]\s*(.+)$", line)
        if match:
            out[match.group(1).strip()] = match.group(2).strip()
    return out


def title_rewrite_normalize_fee(raw: str) -> str:
    """月租规整：360一年→360/年；29/29元/月→29/月；空→空。"""
    value = re.sub(r"\s+", "", str(raw or ""))
    if not value:
        return ""
    value = value.replace("元/月", "")
    year = re.fullmatch(r"(\d+)一年", value)
    if year:
        return f"{year.group(1)}/年"
    if re.fullmatch(r"\d+", value):
        return f"{value}/月"
    return value


def title_rewrite_compose_title(operator: str, fee_raw: str, flow_raw: str, talk_raw: str) -> str:
    """按关键字段拼装标题；0/空值省略；不编造。"""
    parts: list[str] = []
    op = re.sub(r"\s+", "", str(operator or ""))
    if op:
        parts.append(op)
    fee = title_rewrite_normalize_fee(fee_raw)
    if fee:
        parts.append(fee)
    flow = re.sub(r"\s+", "", str(flow_raw or ""))
    if flow and flow != "0":
        parts.append(f"{flow}G通用")
    talk = re.sub(r"\s+", "", str(talk_raw or ""))
    if talk and talk != "0":
        parts.append(f"{talk}分钟通话")
    return " ".join(parts)


def title_rewrite_rewrite_entry(entry: dict, detail_body: str) -> tuple[dict, bool, str]:
    """返回 (新条目, 是否变化, 原因)；详情缺关键字段则不改。"""
    labels = title_rewrite_detail_labels(detail_body)
    fee, flow, talk = labels.get(title_rewrite_LABEL_FEE, ""), labels.get(title_rewrite_LABEL_FLOW, ""), labels.get(title_rewrite_LABEL_TALK, "")
    if not (fee or flow or talk):
        return entry, False, "详情缺关键字段"
    attrs = entry.get("attributes")
    if not isinstance(attrs, dict):
        attrs = {}
        entry = {**entry, "attributes": attrs}
    operator = str(attrs.get("operator") or "")
    base_title = title_rewrite_compose_title(operator, fee, flow, talk)
    if not base_title or len(base_title) > title_rewrite_MAX_TITLE_CHARS:
        return entry, False, "拼装标题为空或过长"
    prefix = str(attrs.get("regionTitle") or "").strip()
    new_title = f"{prefix} {base_title}" if prefix else base_title
    current = str(entry.get("title") or "")
    if current == new_title:
        return entry, False, "已一致"
    cleaned = dict(entry)
    if title_rewrite_TITLE_ORIGINAL not in attrs:
        base_current = (current[len(prefix) + 1:]
                        if prefix and current.startswith(prefix + " ") else current)
        cleaned["attributes"] = {**attrs, title_rewrite_TITLE_ORIGINAL: base_current}
    cleaned["title"] = new_title
    return cleaned, True, "已重写"


def title_rewrite_plan(root: Path, source_root: Path | None = None) -> dict:
    report: dict[str, Any] = {
        "mode": "dry-run", "status": "planned", "total": 0,
        "changed": 0, "unchanged": 0, "missing_detail": 0, "skipped": 0, "details": [],
    }
    for path in entry_shards(root, source_root):
        doc = load_json(path, [])
        if not isinstance(doc, list):
            continue
        for entry in doc:
            if not isinstance(entry, dict) or not entry.get("id"):
                continue
            report["total"] += 1
            detail_path = source_data_path("content/details", root, source_root) / f"{entry['id']}.txt"
            if not detail_path.exists():
                report["missing_detail"] += 1
                continue
            updated, changed, reason = title_rewrite_rewrite_entry(entry, detail_path.read_text(encoding="utf-8"))
            if changed:
                report["changed"] += 1
                report["details"].append({"id": entry["id"], "old": entry.get("title"), "new": updated["title"]})
            elif reason == "已一致":
                report["unchanged"] += 1
            else:
                report["skipped"] += 1
    return report


def title_rewrite_apply_plan(root: Path, report: dict, source_root: Path | None = None) -> dict:
    result: dict[str, Any] = {"status": "applied", "shards": [], "entriesTouched": 0}
    wanted = {x["id"]: x["new"] for x in report.get("details", []) if x.get("id")}
    if not wanted:
        result["entriesTouched"] = 0
        return result
    for path in entry_shards(root, source_root):
        doc = load_json(path, [])
        if not isinstance(doc, list):
            continue
        touched = 0
        new_doc = []
        for entry in doc:
            if isinstance(entry, dict) and entry.get("id") in wanted:
                detail_path = source_data_path("content/details", root, source_root) / f"{entry['id']}.txt"
                updated, changed, _ = title_rewrite_rewrite_entry(entry, detail_path.read_text(encoding="utf-8"))
                if changed:
                    new_doc.append(updated)
                    touched += 1
                    continue
            new_doc.append(entry)
        if touched:
            atomic_write_json(path, new_doc)
            result["shards"].append(path.name)
            result["entriesTouched"] += touched
    return result


def main_rewrite_titles(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="用官方详情关键字段重写条目标题")
    parser.add_argument("--root", required=True, help="站点输出根目录")
    add_source_root_arg(parser)
    parser.add_argument("--apply", action="store_true", help="原子写盘（默认 dry-run）")
    args = parser.parse_args(argv)
    root = Path(args.root).resolve()
    source_root = source_root_from_args(args, root)
    report = title_rewrite_plan(root, source_root)
    if args.apply:
        report["apply"] = title_rewrite_apply_plan(root, report, source_root)
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0

# ================================================================ write_region_fields

import argparse
import json
import os
import sys
import tempfile
from pathlib import Path
from typing import Any

from paths import add_source_root_arg, source_data_path, source_root_from_args

region_fields_SCRIPTS = Path(__file__).resolve().parent
if str(region_fields_SCRIPTS) not in sys.path:
    sys.path.insert(0, str(region_fields_SCRIPTS))

import regions  # noqa: E402

region_fields_ALLOW_KEY = "allowRegions"
region_fields_DENY_KEY = "denyRegions"








def region_fields_province_order(root: Path, source_root: Path | None = None) -> tuple[list[str], dict[str, int]]:
    """从内置地区字典读省级地区名与行政顺序（legacy 覆盖可选）。"""
    cfg = regions.load_region_config(root)
    provinces = [str(p.get("name") or "") for p in cfg.get("provinces", []) if isinstance(p, dict)]
    provinces = [p for p in provinces if p]
    order = {name: i for i, name in enumerate(provinces)}
    return provinces, order


def region_fields_split_names(value: Any) -> set[str]:
    return {x.strip() for x in str(value or "").split("、") if x.strip()}


def region_fields_sort_regions(names: set[str], order: dict[str, int]) -> list[str]:
    return sorted(names, key=lambda n: (order.get(n, 10_000), n))


def region_fields_province_code_names(root: Path, source_root: Path | None = None) -> dict[str, str]:
    """从内置地区字典读省级行政区代码到规范名的映射（legacy 覆盖可选）。"""
    cfg = regions.load_region_config(root)
    result: dict[str, str] = {}
    for item in cfg.get("provinces", []):
        if not isinstance(item, dict):
            continue
        code = str(item.get("code") or "").strip()
        name = str(item.get("name") or "").strip()
        if code and name:
            result[code] = name
    return result


def region_fields_split_codes(value: Any) -> set[str]:
    return {x.strip() for x in str(value or "").replace("、", ",").split(",") if x.strip()}


def region_fields_full_deny_provinces(attrs: dict, order: dict[str, int], code_names: dict[str, str]) -> set[str]:
    """全省禁发 = codes − partialCodes，保守保留以审单/待审/审核片段。

    历史条目没有 codes 时回退使用 names；否则 names 含市级片段，不能整省排除。
    """
    names = {n for n in region_fields_split_names(attrs.get("denyRegion.names")) if n in order}
    codes = region_fields_split_codes(attrs.get("denyRegion.codes"))
    if not codes or not any(code in code_names for code in codes):
        return names

    partial = region_fields_split_codes(attrs.get("denyRegion.partialCodes"))
    full = codes - partial

    try:
        city_map = json.loads(str(attrs.get("denyRegion.cityMap") or "{}") or "{}") or {}
    except (TypeError, ValueError):
        city_map = {}
    if isinstance(city_map, dict):
        for code in partial:
            name = code_names.get(code, "")
            label = str(city_map.get(name, ""))
            if any(token in label for token in ("以审单", "待审", "审核")):
                full.add(code)

    return {code_names[code] for code in full if code in code_names and code_names[code] in order}


def region_fields_compute_fields(
    entry: dict,
    provinces: list[str],
    order: dict[str, int],
    code_names: dict[str, str] | None = None,
) -> tuple[dict, bool, str]:
    """返回 (新条目, 是否变化, 口径标签)。"""
    attrs = entry.get("attributes")
    if not isinstance(attrs, dict) or not entry.get("id"):
        return entry, False, "skip"
    if code_names is None:
        code_names = region_fields_province_code_names(region_fields_SCRIPTS.parent)

    # 禁发：官方详情原文 observed；市级片段不收敛为全省禁发。
    deny: set[str] = set()
    if str(attrs.get("denyRegion.evidence") or "") == "observed":
        deny = region_fields_full_deny_provinces(attrs, order, code_names)

    # 明确可发：标题 inferred + 详情 allowlist observed。
    explicit: set[str] = set()
    if str(attrs.get("regionScope.evidence") or "") == "inferred":
        explicit |= {n for n in region_fields_split_names(attrs.get("regionScope.available")) if n in order}
    if str(attrs.get("detailRegion.evidence") or "") == "observed":
        explicit |= {n for n in region_fields_split_names(attrs.get("detailRegion.names")) if n in order}

    # 禁发补集：有禁发清单才取；未列入禁发的省级地区视为推断可办。
    complement = {p for p in provinces if p not in deny} if deny else set()
    allow = explicit | complement

    if deny and explicit:
        basis = "mixed"
    elif deny:
        basis = "complement"
    elif explicit:
        basis = "explicit"
    else:
        basis = "none"

    new_attrs = dict(attrs)
    changed = False
    for key, values in ((region_fields_DENY_KEY, deny), (region_fields_ALLOW_KEY, allow)):
        expected = "、".join(region_fields_sort_regions(values, order)) if values else None
        current = new_attrs.get(key)
        if expected is None:
            if key in new_attrs:
                del new_attrs[key]
                changed = True
        elif current != expected:
            new_attrs[key] = expected
            changed = True

    if not changed:
        return entry, False, basis
    cleaned = dict(entry)
    cleaned["attributes"] = new_attrs
    return cleaned, True, basis


def region_fields_plan(root: Path, source_root: Path | None = None) -> dict:
    provinces, order = region_fields_province_order(root, source_root)
    code_names = region_fields_province_code_names(root, source_root)
    report: dict[str, Any] = {
        "mode": "dry-run", "status": "planned", "total": 0,
        "changed": 0, "unchanged": 0, "skipped": 0,
        "basis": {"explicit": 0, "complement": 0, "mixed": 0, "none": 0},
        "allowCount": 0, "denyCount": 0, "details": [],
    }
    for path in entry_shards(root, source_root):
        doc = load_json(path, [])
        if not isinstance(doc, list):
            continue
        for entry in doc:
            if not isinstance(entry, dict) or not entry.get("id"):
                continue
            report["total"] += 1
            updated, changed, basis = region_fields_compute_fields(entry, provinces, order, code_names)
            report["basis"][basis] = report["basis"].get(basis, 0) + 1
            attrs = updated.get("attributes", {})
            if attrs.get(region_fields_ALLOW_KEY):
                report["allowCount"] += 1
            if attrs.get(region_fields_DENY_KEY):
                report["denyCount"] += 1
            if changed:
                report["changed"] += 1
                if len(report["details"]) < 8:
                    report["details"].append({
                        "id": entry["id"],
                        "basis": basis,
                        "denyRegions": attrs.get(region_fields_DENY_KEY, ""),
                        "allowRegions": attrs.get(region_fields_ALLOW_KEY, ""),
                    })
            else:
                report["unchanged"] += 1
    return report


def region_fields_apply_plan(root: Path, report: dict, source_root: Path | None = None) -> dict:
    provinces, order = region_fields_province_order(root, source_root)
    code_names = region_fields_province_code_names(root, source_root)
    result: dict[str, Any] = {"status": "applied", "shards": [], "entriesTouched": 0}
    for path in entry_shards(root, source_root):
        doc = load_json(path, [])
        if not isinstance(doc, list):
            continue
        touched = 0
        new_doc = []
        for entry in doc:
            if isinstance(entry, dict) and entry.get("id"):
                updated, changed, _ = region_fields_compute_fields(entry, provinces, order, code_names)
                if changed:
                    new_doc.append(updated)
                    touched += 1
                    continue
            new_doc.append(entry)
        if touched:
            atomic_write_json(path, new_doc)
            result["shards"].append(path.name)
            result["entriesTouched"] += touched
    return result


def main_write_region_fields(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="写可发/禁发两个筛选字段")
    parser.add_argument("--root", required=True, help="站点输出根目录")
    add_source_root_arg(parser)
    parser.add_argument("--apply", action="store_true", help="原子写盘（默认 dry-run）")
    args = parser.parse_args(argv)
    root = Path(args.root).resolve()
    source_root = source_root_from_args(args, root)
    report = region_fields_plan(root, source_root)
    if args.apply:
        report["apply"] = region_fields_apply_plan(root, report, source_root)
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0

# ================================================================ normalize_multisource

import argparse
import json
import os
import sys
import tempfile
from pathlib import Path
from typing import Any

from paths import add_source_root_arg, source_data_path, source_root_from_args

normalize_SCRIPTS = Path(__file__).resolve().parent
if str(normalize_SCRIPTS) not in sys.path:
    sys.path.insert(0, str(normalize_SCRIPTS))

normalize_clamp_tag_bytes = ingest_clamp_tag_bytes






def normalize_normalize_entry(entry: dict) -> tuple[dict, bool]:
    """规范化单条：标签截断、标题重复地区前缀去重。返回 (新条目, 是否变化)。"""
    if not isinstance(entry, dict):
        return entry, False
    updated = dict(entry)
    changed = False
    tags = entry.get("tags")
    if isinstance(tags, list):
        new_tags = list(dict.fromkeys(
            t for t in (normalize_clamp_tag_bytes(x) for x in tags if isinstance(x, str))
            if t and not t.startswith(("可发:", "禁发:", "推断可发"))
        ))
        if new_tags != tags:
            updated["tags"] = new_tags
            changed = True
    attrs = entry.get("attributes") if isinstance(entry.get("attributes"), dict) else {}
    prefix = str(attrs.get("regionTitle") or "").strip()
    title = str(entry.get("title") or "")
    if prefix and title.startswith(prefix + " "):
        rest = title[len(prefix) + 1:]
        # 原始标题自带省名时，F 批又加了一次前缀：剥掉一层重复的省名
        # （可能带空格，也可能紧接运营商，如「海南 海南电信…」）。
        if rest.startswith(prefix) and len(rest) > len(prefix):
            tail = rest[len(prefix):].lstrip(" ，、")
            if tail:
                # 保留一份地区前缀：add_region_to_titles 要求标题带前缀，
                # 只剥掉多出来的那一层，避免两次清洗互相回写。
                deduped = f"{prefix} {tail}"
                if deduped != title:
                    updated["title"] = deduped
                    changed = True
    return updated, changed


def normalize_plan(root: Path, source_root: Path | None = None) -> dict:
    report: dict[str, Any] = {
        "mode": "dry-run", "status": "planned", "total": 0,
        "changed": 0, "tag_truncated": 0, "title_deduped": 0, "files": [], "details": [],
    }
    for path in sorted(source_data_path("entries", root, source_root).glob("*.json")):
        doc = load_json(path, None)
        if not isinstance(doc, list):
            continue
        new_doc = []
        file_changed = False
        for entry in doc:
            report["total"] += 1
            updated, changed = normalize_normalize_entry(entry)
            if changed:
                report["changed"] += 1
                file_changed = True
                if isinstance(entry.get("tags"), list) and updated.get("tags") != entry.get("tags"):
                    report["tag_truncated"] += 1
                if updated.get("title") != entry.get("title"):
                    report["title_deduped"] += 1
                report["details"].append({"id": entry.get("id"),
                                          "old": entry.get("title"), "new": updated.get("title")})
            new_doc.append(updated)
        if file_changed:
            rel = f"data/entries/{path.name}"
            report["files"].append(rel)
            report.setdefault("planned", {})[rel] = new_doc
    return report


def normalize_apply_plan(root: Path, report: dict, source_root: Path | None = None) -> dict:
    planned = report.get("planned") or {}
    for rel, doc in planned.items():
        inside = str(rel).replace("\\", "/")
        if inside.startswith("data/"):
            inside = inside[len("data/"):]
        atomic_write_json(source_data_path(inside, root, source_root), doc)
    return {"status": "applied" if planned else "unchanged", "written": sorted(planned)}


def main_normalize_multisource(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="多源入库后规范化（默认 dry-run，零网络）")
    parser.add_argument("--root", default=".", help="站点输出根目录")
    add_source_root_arg(parser)
    parser.add_argument("--apply", action="store_true", help="原子写盘；默认只读")
    args = parser.parse_args(argv)
    root = Path(args.root).resolve()
    source_root = source_root_from_args(args, root)
    report = normalize_plan(root, source_root)
    if args.apply:
        report["apply"] = normalize_apply_plan(root, report, source_root)
    report.pop("planned", None)
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0

# ================================================================ ingest_knowledge

import argparse
import hashlib
import json
import os
import re
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

legacy_k_KNOWLEDGE_DIR = "content/knowledge"
legacy_k_OUT_DIR = "data/knowledge"
legacy_k_CONTENT_DIR = "data/content"
legacy_k_ID_RE = re.compile(r"^kn-[0-9]{8}-[0-9a-f]{6}$")
legacy_k_SLUG_RE = re.compile(r"^[a-z0-9-]+$")
legacy_k_FRONT_MATTER_RE = re.compile(r"\A---\s*\n(.*?)\n---\s*\n", re.S)
legacy_k_TRI_STATE = frozenset({"observed", "inferred", "missing"})
legacy_k_REQUIRED_FIELDS = ("title", "summary", "evidence", "slug", "published_at")


class legacy_k_KnowledgeError(Exception):
    """knowledge 转换前置条件不满足，显式阻断。"""


def legacy_k_utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def legacy_k_parse_ingest_date(value: str) -> datetime:
    """解析 --date；固定 id 日期与分片月份，便于批量迁移重跑幂等。"""
    try:
        return datetime.strptime(value, "%Y-%m-%d").replace(tzinfo=timezone.utc)
    except ValueError as exc:
        raise argparse.ArgumentTypeError(f"日期格式非法：{value!r}，期望 YYYY-MM-DD") from exc






def legacy_k_parse_front_matter(text: str) -> tuple[dict, str]:
    """简单 YAML 子集：key: value、key: [a, b]、多行 - item；零依赖。"""
    match = legacy_k_FRONT_MATTER_RE.match(text)
    if not match:
        raise legacy_k_KnowledgeError("MD 缺少 --- front matter --- 块")
    header, body = match.group(1), text[match.end():]
    data: dict[str, Any] = {}
    current_list: str | None = None
    for raw in header.splitlines():
        line = raw.rstrip()
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        stripped = line.strip()
        if stripped.startswith("- ") and current_list:
            data.setdefault(current_list, []).append(legacy_k__scalar(stripped[2:]))
            continue
        current_list = None
        if ":" not in stripped:
            raise legacy_k_KnowledgeError(f"front matter 行缺少冒号：{stripped!r}")
        key, value = stripped.split(":", 1)
        key, value = key.strip(), value.strip()
        if value == "":
            current_list = key
            data[key] = []
        elif value.startswith("[") and value.endswith("]"):
            data[key] = [legacy_k__scalar(x) for x in value[1:-1].split(",") if x.strip()]
        else:
            data[key] = legacy_k__scalar(value)
    return data, body.strip()


def legacy_k__scalar(value: str) -> Any:
    v = value.strip().strip('"').strip("'")
    if v.lower() in ("true", "false"):
        return v.lower() == "true"
    if v.lower() in ("null", "none", "~"):
        return None
    if re.fullmatch(r"-?\d+", v):
        return int(v)
    return v


def legacy_k_strip_markdown(body: str) -> str:
    text = re.sub(r"```.*?```", "", body, flags=re.S)
    text = re.sub(r"!\[.*?\]\(.*?\)", "", text)
    text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)
    text = re.sub(r"^#{1,6}\s+", "", text, flags=re.M)
    text = re.sub(r"[*_>`]", "", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def legacy_k_count_words(text: str) -> int:
    chinese = len(re.findall(r"[\u4e00-\u9fff]", text))
    words = len(re.findall(r"[A-Za-z0-9]+", text))
    return chinese + words


def legacy_k_validate_meta(meta: dict, source: str) -> list[str]:
    errors: list[str] = []
    for field in legacy_k_REQUIRED_FIELDS:
        if field not in meta or meta[field] in (None, ""):
            errors.append(f"{source}: 缺必填字段 {field}")
    slug = str(meta.get("slug") or "")
    if slug and not legacy_k_SLUG_RE.match(slug):
        errors.append(f"{source}: slug 非法（期望小写字母/数字/连字符）")
    evidence = str(meta.get("evidence") or "")
    if evidence and evidence not in legacy_k_TRI_STATE:
        errors.append(f"{source}: evidence 非法 {evidence!r}（期望 observed/inferred/missing）")
    if evidence == "inferred" and not str(meta.get("derivation") or "").strip():
        errors.append(f"{source}: inferred 必须有 derivation 推导链")
    for list_field in ("tags", "topics", "source_refs"):
        value = meta.get(list_field, [])
        if value is not None and not isinstance(value, list):
            errors.append(f"{source}: {list_field} 必须是数组")
    return errors


def legacy_k_build_knowledge_record(meta: dict, body: str, *, now: datetime) -> dict:
    """从 front matter + 正文构造知识记录；slug 决定 id，body 决定 hash。"""
    slug = str(meta["slug"])
    plain = legacy_k_strip_markdown(body)
    body_hash = hashlib.sha256(plain.encode("utf-8")).hexdigest()
    day = now.astimezone(timezone.utc).strftime("%Y%m%d")
    digest = hashlib.sha256(f"kn:{slug}".encode("utf-8")).hexdigest()[:6]
    eid = f"kn-{day}-{digest}"
    month = now.astimezone(timezone.utc).strftime("%Y-%m")
    return {
        "id": eid,
        "title": str(meta["title"]),
        "summary": str(meta["summary"]),
        "tags": [str(x) for x in (meta.get("tags") or [])],
        "topics": [str(x) for x in (meta.get("topics") or [])],
        "evidence": str(meta["evidence"]),
        "source_refs": [str(x) for x in (meta.get("source_refs") or [])],
        "derivation": str(meta.get("derivation") or "") or None,
        "body_md_path": f"{legacy_k_KNOWLEDGE_DIR}/{slug}.md",
        "slug": slug,
        "published_at": str(meta["published_at"]),
        "words": legacy_k_count_words(plain),
        "content_path": f"{legacy_k_CONTENT_DIR}/{eid}.txt",
        "updated_at": legacy_k_utc_now(),
        "body_hash": body_hash,
        "_sample": bool(meta.get("_sample", False)),
        "_month": month,
    }


def legacy_k_plan_knowledge(root: Path, *, now: datetime | None = None) -> dict:
    """扫描 knowledge MD，产出计划；不写盘、不改真源。"""
    now = now or datetime.now(timezone.utc)
    source_dir = root / legacy_k_KNOWLEDGE_DIR
    result: dict[str, Any] = {
        "schema": "knowledge-ingest/v1",
        "status": "planned",
        "mode": "dry-run",
        "note": "missing 为草稿态，仅入分片不进检索索引（build 侧过滤）",
        "total": 0,
        "planned": [],
        "skipped": [],
        "errors": [],
    }
    if not source_dir.exists():
        return result
    for path in sorted(source_dir.glob("*.md")):
        result["total"] += 1
        try:
            text = path.read_text(encoding="utf-8")
            meta, body = legacy_k_parse_front_matter(text)
        except (OSError, legacy_k_KnowledgeError) as exc:
            result["errors"].append(f"{path.name}: {exc}")
            continue
        errors = legacy_k_validate_meta(meta, path.name)
        if errors:
            result["errors"].extend(errors)
            continue
        record = legacy_k_build_knowledge_record(meta, body, now=now)
        month = record.pop("_month")
        existing = legacy_k__find_existing(root, record["id"])
        if existing and existing.get("body_hash") == record["body_hash"]:
            result["skipped"].append({"id": record["id"], "reason": "body_hash 未变"})
            continue
        result["planned"].append({
            "id": record["id"],
            "title": record["title"],
            "evidence": record["evidence"],
            "body_hash": record["body_hash"],
            "month": month,
            "record": record,
            "body_text": legacy_k_strip_markdown(body) + "\n",
        })
    if result["errors"]:
        result["status"] = "partial"
    display = {k: v for k, v in result.items() if k != "planned"}
    display["planned"] = [
        {k: v for k, v in item.items() if k not in ("record", "body_text")}
        for item in result["planned"]
    ]
    result["display"] = display
    return result


def legacy_k__find_existing(root: Path, kid: str) -> dict | None:
    out_dir = root / legacy_k_OUT_DIR
    if not out_dir.exists():
        return None
    for path in sorted(out_dir.glob("*.json")):
        try:
            doc = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        if not isinstance(doc, list):
            continue
        for item in doc:
            if isinstance(item, dict) and item.get("id") == kid:
                return item
    return None


def legacy_k_apply_knowledge(root: Path, report: dict) -> dict:
    """按计划原子写分片与派生 txt；missing 草稿不进索引由 build 侧过滤。"""
    applied: dict[str, list[dict]] = {}
    for item in report.get("planned") or []:
        record = dict(item["record"])
        month = record.pop("_month", item.get("month", ""))
        applied.setdefault(month, []).append(record)
        atomic_write_text(root / record["content_path"], item["body_text"])
    for month, records in applied.items():
        path = root / legacy_k_OUT_DIR / f"{month}.json"
        atomic_write_json(path, records)
    return {
        "status": "applied" if not report.get("errors") else "partial",
        "written": [f"{legacy_k_OUT_DIR}/{m}.json" for m in sorted(applied)],
        "count": sum(len(v) for v in applied.values()),
    }


def main_ingest_knowledge(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="knowledge MD→JSON 转换（默认零写盘）")
    parser.add_argument("--root", default=".", help="项目根目录")
    parser.add_argument("--date", type=legacy_k_parse_ingest_date, default=None,
                        help="固定 id 日期与分片月份 YYYY-MM-DD；默认当天 UTC")
    parser.add_argument("--apply", action="store_true", help="真实写盘；默认只读 dry-run")
    args = parser.parse_args(argv)
    root = Path(args.root).resolve()
    report = legacy_k_plan_knowledge(root, now=args.date)
    if args.apply:
        applied = legacy_k_apply_knowledge(root, report)
        report["apply"] = applied
        report["display"]["apply"] = applied
    print(json.dumps(report["display"], ensure_ascii=False, indent=2))
    return 0 if report.get("status") in {"planned", "applied"} else 1

# ================================================================ knowledge_source

import argparse
import hashlib
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from paths import (
    add_source_root_arg,
    output_data_path,
    resolve_source_root,
    source_data_path,
    source_root_from_args,
)

ksource_ID_RE = legacy_k_ID_RE
ksource_SLUG_RE = legacy_k_SLUG_RE
ksource_TRI_STATE = legacy_k_TRI_STATE
ksource_count_words = legacy_k_count_words
ksource_strip_markdown = legacy_k_strip_markdown

ksource_SOURCE_DIR = "data/knowledge-source"
ksource_OUT_DIR = "data/knowledge"
ksource_CONTENT_DIR = "data/content"
ksource_SOURCE_SCHEMA = "kb/knowledge-source-v1"
ksource_SOURCE_REQUIRED = ("title", "summary", "body", "evidence", "slug", "published_at")
ksource_DERIVED_FIELDS = frozenset({"id", "body_hash", "content_path", "words", "updated_at", "_month"})


class ksource_SourceError(Exception):
    """knowledge 真源前置条件不满足，显式阻断。"""


def ksource__digest_id(slug: str, published_at: str) -> str:
    """id = kn-<published_at 日期>-<sha256('kn:'+slug)[:6]>，确定性、slug 固定。"""
    day = published_at[:10].replace("-", "")
    if not re.fullmatch(r"[0-9]{8}", day):
        raise ksource_SourceError(f"published_at 无法生成 id 日期段：{published_at!r}")
    digest = hashlib.sha256(f"kn:{slug}".encode("utf-8")).hexdigest()[:6]
    return f"kn-{day}-{digest}"


def ksource_validate_source(record: dict, source: str) -> list[str]:
    errors: list[str] = []
    if not isinstance(record, dict):
        return [f"{source}: 一行必须为 JSON 对象"]
    for field in ksource_SOURCE_REQUIRED:
        if field not in record or record[field] in (None, ""):
            errors.append(f"{source}: 缺必填字段 {field}")
    for field in ksource_DERIVED_FIELDS:
        if field in record:
            errors.append(f"{source}: 派生字段 {field} 不得写入真源")
    slug = str(record.get("slug") or "")
    if slug and not ksource_SLUG_RE.match(slug):
        errors.append(f"{source}: slug 非法（期望小写字母/数字/连字符）")
    evidence = str(record.get("evidence") or "")
    if evidence and evidence not in ksource_TRI_STATE:
        errors.append(f"{source}: evidence 非法 {evidence!r}（期望 observed/inferred/missing）")
    if evidence == "inferred" and not str(record.get("derivation") or "").strip():
        errors.append(f"{source}: inferred 必须有 derivation 推导链")
    for list_field in ("tags", "topics", "source_refs"):
        value = record.get(list_field, [])
        if value is not None and not isinstance(value, list):
            errors.append(f"{source}: {list_field} 必须是数组")
        if isinstance(value, list) and any(not isinstance(x, str) for x in value):
            errors.append(f"{source}: {list_field} 元素必须是字符串")
    if "id" in record and not ksource_ID_RE.match(str(record["id"])):
        errors.append(f"{source}: id 格式非法 {record['id']!r}")
    return errors


def ksource_build_shard_record(record: dict) -> dict:
    """从真源构造分片记录：补派生字段，不改真源入参。"""
    slug = str(record["slug"])
    published_at = str(record["published_at"])
    eid = str(record.get("id") or ksource__digest_id(slug, published_at))
    body = str(record["body"])
    plain = ksource_strip_markdown(body)
    body_hash = hashlib.sha256(plain.encode("utf-8")).hexdigest()
    month = published_at[:7]
    out = {
        "id": eid,
        "title": str(record["title"]),
        "summary": str(record["summary"]),
        "tags": [str(x) for x in (record.get("tags") or [])],
        "topics": [str(x) for x in (record.get("topics") or [])],
        "evidence": str(record["evidence"]),
        "source_refs": [str(x) for x in (record.get("source_refs") or [])],
        "derivation": str(record.get("derivation") or "") or None,
        "slug": slug,
        "published_at": published_at,
        "words": ksource_count_words(plain),
        "content_path": f"{ksource_CONTENT_DIR}/{eid}.txt",
        "updated_at": published_at,
        "body_hash": body_hash,
        "_sample": bool(record.get("_sample", False)),
        "_month": month,
        "_body_text": plain + "\n",
    }
    return out


def ksource_load_source(root: Path, source_root: Path | None = None) -> tuple[list[dict], list[str]]:
    """读取 JSONL 真源；逐行 JSON 解析，坏行显式收集，不静默跳过。"""
    records: list[dict] = []
    errors: list[str] = []
    source_dir = source_data_path("knowledge-source", root, source_root)
    if not source_dir.exists():
        return records, errors
    display_root = resolve_source_root(root, source_root)
    for path in sorted(source_dir.glob("*.jsonl")):
        text = path.read_text(encoding="utf-8")
        for lineno, line in enumerate(text.splitlines(), 1):
            if not line.strip():
                continue
            source = f"{path.relative_to(display_root)}:{lineno}"
            try:
                item = json.loads(line)
            except json.JSONDecodeError as exc:
                errors.append(f"{source}: JSON 解析失败 {exc.msg}")
                continue
            errs = ksource_validate_source(item, source)
            if errs:
                errors.extend(errs)
                continue
            records.append(item)
    return records, errors


def ksource__find_existing(root: Path, kid: str) -> dict | None:
    out_dir = output_data_path("knowledge", root)
    if not out_dir.exists():
        return None
    for path in sorted(out_dir.glob("*.json")):
        try:
            doc = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        if not isinstance(doc, list):
            continue
        for item in doc:
            if isinstance(item, dict) and item.get("id") == kid:
                return item
    return None


def ksource_plan_source(root: Path, source_root: Path | None = None) -> dict:
    """扫描真源生成计划；不写盘、不改真源。"""
    result: dict[str, Any] = {
        "schema": "knowledge-source-ingest/v1",
        "status": "planned",
        "mode": "dry-run",
        "note": "missing 为草稿态，仅入分片不进检索索引（build 侧过滤）",
        "source_schema": ksource_SOURCE_SCHEMA,
        "total": 0,
        "planned": [],
        "skipped": [],
        "errors": [],
    }
    records, errors = ksource_load_source(root, source_root)
    result["total"] = len(records)
    result["errors"].extend(errors)
    seen: set[str] = set()
    for record in records:
        shard = ksource_build_shard_record(record)
        if shard["id"] in seen:
            result["errors"].append(f"重复 id {shard['id']}（slug 冲突）")
            continue
        seen.add(shard["id"])
        existing = ksource__find_existing(root, shard["id"])
        if existing and existing.get("body_hash") == shard["body_hash"]:
            result["skipped"].append({"id": shard["id"], "reason": "body_hash 未变"})
            continue
        month = shard.pop("_month")
        body_text = shard.pop("_body_text")
        result["planned"].append({
            "id": shard["id"],
            "title": shard["title"],
            "evidence": shard["evidence"],
            "body_hash": shard["body_hash"],
            "month": month,
            "record": shard,
            "body_text": body_text,
        })
    if result["errors"]:
        result["status"] = "partial"
    display = {k: v for k, v in result.items() if k != "planned"}
    display["planned"] = [
        {k: v for k, v in item.items() if k not in ("record", "body_text")}
        for item in result["planned"]
    ]
    result["display"] = display
    return result


def ksource_apply_source(root: Path, report: dict) -> dict:
    """按计划原子写分片与派生 txt；missing 草稿不进索引由 build 侧过滤。"""
    applied: dict[str, list[dict]] = {}
    for item in report.get("planned") or []:
        record = dict(item["record"])
        month = item["month"]
        applied.setdefault(month, []).append(record)
        content_rel = str(record["content_path"])
        if content_rel.startswith("data/"):
            content_rel = content_rel[len("data/"):]
        atomic_write_text(output_data_path(content_rel, root), item["body_text"])
    for month, records in applied.items():
        path = output_data_path(f"knowledge/{month}.json", root)
        atomic_write_json(path, records)
    return {
        "status": "applied" if not report.get("errors") else "partial",
        "written": [f"{ksource_OUT_DIR}/{m}.json" for m in sorted(applied)],
        "count": sum(len(v) for v in applied.values()),
    }


def main_knowledge_source(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="knowledge JSONL 真源→分片转换（默认零写盘）")
    parser.add_argument("--root", default=".", help="站点输出根目录")
    add_source_root_arg(parser)
    parser.add_argument("--apply", action="store_true", help="真实写盘；默认只读 dry-run")
    args = parser.parse_args(argv)
    root = Path(args.root).resolve()
    report = ksource_plan_source(root, source_root_from_args(args, root))
    if args.apply:
        applied = ksource_apply_source(root, report)
        report["apply"] = applied
        report["display"]["apply"] = applied
    print(json.dumps(report["display"], ensure_ascii=False, indent=2))
    return 0 if report.get("status") in {"planned", "applied"} else 1

# ================================================================ faq_to_knowledge

import argparse
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from paths import (
    add_source_root_arg,
    source_data_path,
    source_root_from_args,
)

faq2k_FAQS_REL = "data/faqs.json"
faq2k_SOURCE_REL = "data/knowledge-source"
faq2k_FAQS_SCHEMA = "faqs/v1"
faq2k_SLUG_RE = re.compile(r"^[a-z0-9-]+$")
faq2k_DEFAULT_DATE = "2026-12-09"
faq2k_SUMMARY_LIMIT = 300


class faq2k_FaqToKnowledgeError(Exception):
    """FAQ 迁移前置条件不满足，显式阻断。"""


def faq2k_parse_date(value: str) -> datetime:
    """解析 --date；只接受 YYYY-MM-DD，统一按 UTC 零点。"""
    try:
        return datetime.strptime(value, "%Y-%m-%d").replace(tzinfo=timezone.utc)
    except ValueError as exc:
        raise argparse.ArgumentTypeError(f"日期格式非法：{value!r}，期望 YYYY-MM-DD") from exc


def faq2k_one_line(value: Any) -> str:
    """schema 标量不含跨行，压成单行且保留原字样。"""
    return re.sub(r"\s+", " ", str(value or "").strip())


def faq2k_clip_summary(text: str) -> tuple[str, bool]:
    """摘要受 schema maxLength=300 约束；截断是显式行为。"""
    if len(text) <= faq2k_SUMMARY_LIMIT:
        return text, False
    return text[:faq2k_SUMMARY_LIMIT - 1] + "…", True


def faq2k_flatten_faqs(doc: dict) -> list[dict]:
    """展开 faqs/v1 的 segments → groups → items；结构异常显式报错。"""
    if not isinstance(doc, dict) or doc.get("schema") != faq2k_FAQS_SCHEMA:
        raise faq2k_FaqToKnowledgeError(f"{faq2k_FAQS_REL} schema 非法，期望 {faq2k_FAQS_SCHEMA}")
    rows: list[dict] = []
    for segment in doc.get("segments") or []:
        if not isinstance(segment, dict):
            raise faq2k_FaqToKnowledgeError("segments 中存在非对象元素")
        segment_label = faq2k_one_line(segment.get("label"))
        for group in segment.get("groups") or []:
            if not isinstance(group, dict):
                raise faq2k_FaqToKnowledgeError("groups 中存在非对象元素")
            group_label = faq2k_one_line(group.get("label"))
            for item in group.get("items") or []:
                if not isinstance(item, dict):
                    raise faq2k_FaqToKnowledgeError("items 中存在非对象元素")
                rows.append({
                    "id": faq2k_one_line(item.get("id")),
                    "question": faq2k_one_line(item.get("question")),
                    "answer": str(item.get("answer") or "").strip(),
                    "source": faq2k_one_line(item.get("source") or segment.get("source")),
                    "sourceUrl": faq2k_one_line(item.get("sourceUrl") or segment.get("sourceUrl")),
                    "group": group_label,
                    "sourceId": faq2k_one_line(item.get("sourceId")),
                    "segment": faq2k_one_line(segment.get("id")),
                    "segment_label": segment_label,
                })
    return rows


def faq2k_render_record(row: dict, *, date: datetime) -> dict:
    """生成一行真源 JSON 对象；正文 body 为问答原文。"""
    slug = f"faq-{row['id']}"
    summary, _ = faq2k_clip_summary(faq2k_one_line(row["answer"]))
    published_at = date.astimezone(timezone.utc).strftime("%Y-%m-%dT00:00:00Z")
    tags = [x for x in ("FAQ", row["group"], row["source"]) if x]
    topics = [x for x in ("FAQ", row["segment_label"], row["group"]) if x]
    body = f"问题：{row['question']}\n\n回答：{row['answer']}"
    return {
        "title": row["question"],
        "summary": summary,
        "body": body,
        "tags": tags,
        "topics": topics,
        "evidence": "observed",
        "source_refs": [f"faq:{row['id']}"],
        "slug": slug,
        "published_at": published_at,
    }


def faq2k_plan_faq_knowledge(root: Path, *, date: datetime,
                       source_root: Path | None = None) -> dict:
    """扫描 FAQ 生成迁移计划；不写盘、不改真源。"""
    source = source_data_path("faqs.json", root, source_root)
    result: dict[str, Any] = {
        "schema": "faq-to-knowledge/v2",
        "status": "planned",
        "mode": "dry-run",
        "date": date.astimezone(timezone.utc).strftime("%Y-%m-%d"),
        "source_rel": f"{faq2k_SOURCE_REL}/{date.astimezone(timezone.utc).strftime('%Y-%m')}.jsonl",
        "total": 0,
        "planned": [],
        "skipped": [],
        "errors": [],
        "summary_truncated": 0,
    }
    if not source.exists():
        result["status"] = "partial"
        result["errors"].append(f"缺少 {faq2k_FAQS_REL}")
        return result
    try:
        doc = json.loads(source.read_text(encoding="utf-8"))
        rows = faq2k_flatten_faqs(doc)
    except (OSError, json.JSONDecodeError, faq2k_FaqToKnowledgeError) as exc:
        result["status"] = "partial"
        result["errors"].append(str(exc))
        return result

    result["total"] = len(rows)
    existing_lines = faq2k__load_existing(root, result["source_rel"], source_root)
    seen: set[str] = set()
    for index, row in enumerate(rows, 1):
        raw_id = row["id"]
        slug = f"faq-{raw_id}"
        if not raw_id or not faq2k_SLUG_RE.match(slug):
            result["errors"].append(f"#{index}: FAQ id 不能生成合法 slug：{raw_id!r}")
            continue
        if slug in seen:
            result["errors"].append(f"#{index}: slug 重复 {slug}")
            continue
        seen.add(slug)
        if not row["question"] or not row["answer"]:
            result["errors"].append(f"#{index}: question/answer 不得为空（{raw_id}）")
            continue
        record = faq2k_render_record(row, date=date)
        if len(record["summary"]) < 10:
            result["errors"].append(f"#{index}: summary 少于 10 字（{raw_id}）")
            continue
        if len(faq2k_one_line(row["answer"])) > faq2k_SUMMARY_LIMIT:
            result["summary_truncated"] += 1
        line = json.dumps(record, ensure_ascii=False, sort_keys=True)
        if slug in existing_lines:
            if existing_lines[slug] == line:
                result["skipped"].append({"slug": slug, "reason": "内容未变"})
            else:
                result["errors"].append(f"{slug}: 真源已存在且内容不同，拒绝覆盖人工整理")
            continue
        result["planned"].append({
            "slug": slug,
            "faq_id": raw_id,
            "title": record["title"],
            "source_ref": f"faq:{raw_id}",
            "line": line,
        })
    if result["errors"]:
        result["status"] = "partial"
    display = {k: v for k, v in result.items() if k != "planned"}
    display["planned"] = [
        {k: v for k, v in item.items() if k != "line"}
        for item in result["planned"]
    ]
    result["display"] = display
    return result


def faq2k__source_file(root: Path, rel: str, source_root: Path | None = None) -> Path:
    """把对外 data/knowledge-source/... 相对路径映射到真实真源根。"""
    value = str(rel).replace("\\", "/").strip().lstrip("/")
    parts = value.split("/")
    if parts[:2] == ["data", "knowledge-source"]:
        return source_data_path("knowledge-source", root, source_root) / "/".join(parts[2:])
    return root / value


def faq2k__load_existing(root: Path, rel: str,
                   source_root: Path | None = None) -> dict[str, str]:
    path = faq2k__source_file(root, rel, source_root)
    if not path.exists():
        return {}
    out: dict[str, str] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        try:
            item = json.loads(line)
        except json.JSONDecodeError:
            continue
        if isinstance(item, dict) and isinstance(item.get("slug"), str):
            out[item["slug"]] = json.dumps(item, ensure_ascii=False, sort_keys=True)
    return out


def faq2k_apply_faq_knowledge(root: Path, report: dict,
                        source_root: Path | None = None) -> dict:
    """按计划原子追加 JSONL 真源行；绝不回写 FAQ 真源。"""
    rel = report["source_rel"]
    path = faq2k__source_file(root, rel, source_root)
    existing = path.read_text(encoding="utf-8") if path.exists() else ""
    if existing and not existing.endswith("\n"):
        existing += "\n"
    added = [item["line"] for item in report.get("planned") or []]
    content = existing + "".join(line + "\n" for line in added)
    atomic_write_text(path, content)
    return {
        "status": "applied" if not report.get("errors") else "partial",
        "count": len(added),
        "written": [rel],
    }


def main_faq_to_knowledge(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="FAQ → knowledge JSONL 真源（默认零写盘）")
    parser.add_argument("--root", default=".", help="站点输出根目录")
    add_source_root_arg(parser)
    parser.add_argument("--date", type=faq2k_parse_date, default=faq2k_parse_date(faq2k_DEFAULT_DATE),
                        help="固定发布日期与分片日期，格式 YYYY-MM-DD")
    parser.add_argument("--apply", action="store_true", help="真实写盘；默认只读 dry-run")
    args = parser.parse_args(argv)
    root = Path(args.root).resolve()
    source_root = source_root_from_args(args, root)
    report = faq2k_plan_faq_knowledge(root, date=args.date, source_root=source_root)
    if args.apply and not report["errors"]:
        applied = faq2k_apply_faq_knowledge(root, report, source_root)
        report["apply"] = applied
        report["display"]["apply"] = applied
    print(json.dumps(report["display"], ensure_ascii=False, indent=2))
    return 0 if report["status"] in {"planned", "applied"} else 1

# ---------------------------------------------------------------- 兼容命名空间
ingest_entries = SimpleNamespace(
    IngestError=ingest_IngestError,
    enabled_sources=ingest_enabled_sources,
    apply_plan=ingest_apply_plan,
    iso_z=ingest_iso_z,
    DEFAULT_SUMMARY_MIN=ingest_DEFAULT_SUMMARY_MIN,
    build_summary=ingest_build_summary,
    DEFAULT_SUMMARY_MAX=ingest_DEFAULT_SUMMARY_MAX,
    plan_ingest=ingest_plan_ingest,
    stable_id=ingest_stable_id,
    DEFAULT_HOT=ingest_DEFAULT_HOT,
    clamp_tag_bytes=ingest_clamp_tag_bytes,
    entry_key=ingest_entry_key,
    DEFAULT_TAG_LIMIT=ingest_DEFAULT_TAG_LIMIT,
    COLLECTORS=ingest_COLLECTORS,
    existing_entries=ingest_existing_entries,
    nav_to_entry=ingest_nav_to_entry,
    NO_NETWORK_ERROR=ingest_NO_NETWORK_ERROR,
    TAG_BYTE_BUDGET=ingest_TAG_BYTE_BUDGET,
    SCRIPTS=ingest_SCRIPTS,
    ID_RE=ingest_ID_RE,
    utc_now=ingest_utc_now,
)
ingest_details = SimpleNamespace(
    entry_identity=details_entry_identity,
    fields_from_flowcard_detail=details_fields_from_flowcard_detail,
    plan_details=details_plan_details,
    COLLECTORS=details_COLLECTORS,
    SCHEMA=details_SCHEMA,
    nav_identity=details_nav_identity,
    NO_NETWORK_REASON=details_NO_NETWORK_REASON,
    apply_plan=details_apply_plan,
    SCRIPTS=details_SCRIPTS,
    MISSING_API_FIELDS=details_MISSING_API_FIELDS,
    DETAIL_FIELDS=details_DETAIL_FIELDS,
    CLEARABLE_FIELDS=details_CLEARABLE_FIELDS,
    all_entries=details_all_entries,
    fields_from_nav=details_fields_from_nav,
)
classify_regions = SimpleNamespace(
    PREFIX=region_PREFIX,
    classify_entry=region_classify_entry,
    GENERIC=region_GENERIC,
    province_map=region_province_map,
    apply_plan=region_apply_plan,
    plan=region_plan,
    title_hits=region_title_hits,
    evidence_titles=region_evidence_titles,
    SCRIPTS=region_SCRIPTS,
)
classify_deny_regions = SimpleNamespace(
    classify_entry=deny_classify_entry,
    ALLOW_PREFIX=deny_ALLOW_PREFIX,
    province_map=deny_province_map,
    apply_plan=deny_apply_plan,
    city_label=deny_city_label,
    SOURCE_FIELD=deny_SOURCE_FIELD,
    plan=deny_plan,
    DENY_PREFIX=deny_DENY_PREFIX,
    SCRIPTS=deny_SCRIPTS,
    ALL_PREFIXES=deny_ALL_PREFIXES,
)
add_region_to_titles = SimpleNamespace(
    REGION_TITLE=title_region_REGION_TITLE,
    rewrite_entry=title_region_rewrite_entry,
    apply_plan=title_region_apply_plan,
    plan=title_region_plan,
    region_prefix=title_region_region_prefix,
    ADMIN_SUFFIXES=title_region_ADMIN_SUFFIXES,
    short_region=title_region_short_region,
    SCRIPTS=title_region_SCRIPTS,
)
rewrite_titles = SimpleNamespace(
    MAX_TITLE_CHARS=title_rewrite_MAX_TITLE_CHARS,
    normalize_fee=title_rewrite_normalize_fee,
    rewrite_entry=title_rewrite_rewrite_entry,
    LABEL_FEE=title_rewrite_LABEL_FEE,
    TITLE_ORIGINAL=title_rewrite_TITLE_ORIGINAL,
    LABEL_TALK=title_rewrite_LABEL_TALK,
    apply_plan=title_rewrite_apply_plan,
    detail_labels=title_rewrite_detail_labels,
    plan=title_rewrite_plan,
    LABEL_FLOW=title_rewrite_LABEL_FLOW,
    compose_title=title_rewrite_compose_title,
    SCRIPTS=title_rewrite_SCRIPTS,
)
write_region_fields = SimpleNamespace(
    ALLOW_KEY=region_fields_ALLOW_KEY,
    full_deny_provinces=region_fields_full_deny_provinces,
    province_order=region_fields_province_order,
    split_codes=region_fields_split_codes,
    province_code_names=region_fields_province_code_names,
    apply_plan=region_fields_apply_plan,
    sort_regions=region_fields_sort_regions,
    DENY_KEY=region_fields_DENY_KEY,
    plan=region_fields_plan,
    SCRIPTS=region_fields_SCRIPTS,
    compute_fields=region_fields_compute_fields,
    split_names=region_fields_split_names,
)
normalize_multisource = SimpleNamespace(
    clamp_tag_bytes=normalize_clamp_tag_bytes,
    apply_plan=normalize_apply_plan,
    normalize_entry=normalize_normalize_entry,
    plan=normalize_plan,
    SCRIPTS=normalize_SCRIPTS,
)
ingest_knowledge = SimpleNamespace(
    build_knowledge_record=legacy_k_build_knowledge_record,
    FRONT_MATTER_RE=legacy_k_FRONT_MATTER_RE,
    _find_existing=legacy_k__find_existing,
    apply_knowledge=legacy_k_apply_knowledge,
    plan_knowledge=legacy_k_plan_knowledge,
    TRI_STATE=legacy_k_TRI_STATE,
    REQUIRED_FIELDS=legacy_k_REQUIRED_FIELDS,
    _scalar=legacy_k__scalar,
    SLUG_RE=legacy_k_SLUG_RE,
    count_words=legacy_k_count_words,
    parse_ingest_date=legacy_k_parse_ingest_date,
    KnowledgeError=legacy_k_KnowledgeError,
    CONTENT_DIR=legacy_k_CONTENT_DIR,
    strip_markdown=legacy_k_strip_markdown,
    validate_meta=legacy_k_validate_meta,
    OUT_DIR=legacy_k_OUT_DIR,
    parse_front_matter=legacy_k_parse_front_matter,
    KNOWLEDGE_DIR=legacy_k_KNOWLEDGE_DIR,
    ID_RE=legacy_k_ID_RE,
    utc_now=legacy_k_utc_now,
)
knowledge_source = SimpleNamespace(
    SOURCE_SCHEMA=ksource_SOURCE_SCHEMA,
    _find_existing=ksource__find_existing,
    TRI_STATE=ksource_TRI_STATE,
    SLUG_RE=ksource_SLUG_RE,
    _digest_id=ksource__digest_id,
    count_words=ksource_count_words,
    apply_source=ksource_apply_source,
    CONTENT_DIR=ksource_CONTENT_DIR,
    SOURCE_REQUIRED=ksource_SOURCE_REQUIRED,
    build_shard_record=ksource_build_shard_record,
    DERIVED_FIELDS=ksource_DERIVED_FIELDS,
    SOURCE_DIR=ksource_SOURCE_DIR,
    strip_markdown=ksource_strip_markdown,
    load_source=ksource_load_source,
    SourceError=ksource_SourceError,
    OUT_DIR=ksource_OUT_DIR,
    validate_source=ksource_validate_source,
    ID_RE=ksource_ID_RE,
    plan_source=ksource_plan_source,
)
faq_to_knowledge = SimpleNamespace(
    flatten_faqs=faq2k_flatten_faqs,
    FAQS_REL=faq2k_FAQS_REL,
    SUMMARY_LIMIT=faq2k_SUMMARY_LIMIT,
    plan_faq_knowledge=faq2k_plan_faq_knowledge,
    clip_summary=faq2k_clip_summary,
    _source_file=faq2k__source_file,
    FaqToKnowledgeError=faq2k_FaqToKnowledgeError,
    parse_date=faq2k_parse_date,
    SLUG_RE=faq2k_SLUG_RE,
    DEFAULT_DATE=faq2k_DEFAULT_DATE,
    FAQS_SCHEMA=faq2k_FAQS_SCHEMA,
    render_record=faq2k_render_record,
    one_line=faq2k_one_line,
    apply_faq_knowledge=faq2k_apply_faq_knowledge,
    _load_existing=faq2k__load_existing,
    SOURCE_REL=faq2k_SOURCE_REL,
)


# 测试直接 import 的唯一符号（跨阶段重名请走上面的命名空间）
clamp_tag_bytes = ingest_clamp_tag_bytes
TAG_BYTE_BUDGET = ingest_TAG_BYTE_BUDGET
DERIVED_FIELDS = ksource_DERIVED_FIELDS
ID_RE = ksource_ID_RE
apply_source = ksource_apply_source
build_shard_record = ksource_build_shard_record
load_source = ksource_load_source
plan_source = ksource_plan_source
validate_source = ksource_validate_source
legacy_ID_RE = legacy_k_ID_RE
legacy_apply_knowledge = legacy_k_apply_knowledge
legacy_build_knowledge_record = legacy_k_build_knowledge_record
legacy_plan_knowledge = legacy_k_plan_knowledge
legacy_validate_meta = legacy_k_validate_meta


COMMANDS: dict[str, Callable] = {
    "ingest-entries": main_ingest_entries,
    "ingest-details": main_ingest_details,
    "classify-regions": main_classify_regions,
    "classify-deny-regions": main_classify_deny_regions,
    "add-region-to-titles": main_add_region_to_titles,
    "rewrite-titles": main_rewrite_titles,
    "write-region-fields": main_write_region_fields,
    "normalize-multisource": main_normalize_multisource,
    "ingest-knowledge": main_ingest_knowledge,
    "knowledge-source": main_knowledge_source,
    "faq-to-knowledge": main_faq_to_knowledge,
}


def main(argv: list[str] | None = None) -> int:
    """统一 CLI：第一个参数为子命令，其余参数透传给原阶段 main。"""
    args = list(sys.argv[1:] if argv is None else argv)
    if not args or args[0] in {"-h", "--help"} or args[0] not in COMMANDS:
        print("用法：process.py <子命令> [原脚本参数]")
        print("子命令：" + " / ".join(COMMANDS))
        return 0 if args and args[0] in {"-h", "--help"} else 2
    name, rest = args[0], args[1:]
    fn = COMMANDS[name]
    if len(inspect.signature(fn).parameters) >= 1:
        return int(fn(rest))
    return int(fn())


if __name__ == "__main__":
    raise SystemExit(main())
