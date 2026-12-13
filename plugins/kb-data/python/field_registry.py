"""字段注册表：加载/校验/类型映射纯函数。

纪律（v2 字段类型收敛）：
- 注册表只登记信息源直出字段，正文抽取与脚本推断字段不进。
- typed_view() 按注册表把真源字符串转成类型化值，返回新对象，绝不写回真源。
- 缺失值显式留空；数值转换失败进 issues，不静默当 0、不推断不编造。
- 零第三方依赖；默认零网络。
"""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

from paths import source_data_path

REGISTRY_REL = "data/schema/field-registry.json"
REGISTRY_SCHEMA = "kb/field-registry-v1"
TYPE_LIMIT = 8
ALLOWED_TYPES = frozenset({
    "text", "enum", "multi", "date", "number", "boolean", "relation", "url",
})
ALLOWED_STATS = frozenset({"group", "number", "skip"})
ALLOWED_DERIVED_RULES = frozenset({"ageMin", "ageMax", "termMonths"})
# 八种类型之外 no attachment：附件用 url + multiple=true 表达。
ISO_Z_RE = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$")
NUM_RE = re.compile(r"^-?\d+(?:\.\d+)?$")
# 归一规则：只认"起点-终点"区间与"数字+可选单位|无"两种口径；其余留空记 issue。
AGE_RANGE_RE = re.compile(r"^\s*(\d{1,3})\s*[-~～—至]\s*(\d{1,3})")
TERM_MONTHS_RE = re.compile(r"^\s*(\d{1,3})")


class RegistryError(Exception):
    """注册表口径错误。"""


def load_registry(root: Path, source_root: Path | None = None) -> dict:
    """加载并校验注册表；口径不符直接抛错，不静默降级。"""
    path = source_data_path("schema/field-registry.json", root, source_root)
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise RegistryError(f"字段注册表不可读：{path}") from exc
    errors = validate_registry(doc)
    if errors:
        raise RegistryError("字段注册表校验失败：" + "; ".join(errors))
    return doc


def validate_registry(doc: dict) -> list[str]:
    errors: list[str] = []
    if not isinstance(doc, dict):
        return ["根节点必须是对象"]
    if doc.get("schema") != REGISTRY_SCHEMA:
        errors.append(f"schema 期望 {REGISTRY_SCHEMA}")
    if doc.get("type_limit") != TYPE_LIMIT:
        errors.append(f"type_limit 期望 {TYPE_LIMIT}")
    types = doc.get("types")
    if not isinstance(types, dict) or set(types) != ALLOWED_TYPES:
        errors.append("types 必须恰好声明八种类型")
    fields = doc.get("fields")
    if not isinstance(fields, list) or not fields:
        return errors + ["fields 必须是非空数组"]

    seen: set[tuple[str, str]] = set()
    for item in fields:
        if not isinstance(item, dict):
            errors.append("fields 含非对象项")
            continue
        key = str(item.get("key") or "")
        path = str(item.get("path") or "")
        kind = str(item.get("type") or "")
        if not key:
            errors.append("字段缺 key")
            continue
        if path not in ("top", "attributes"):
            errors.append(f"{key}: path 仅允许 top/attributes")
        if kind not in ALLOWED_TYPES:
            errors.append(f"{key}: 非法类型 {kind}")
        if (key, path) in seen:
            errors.append(f"{key}@{path}: key 重复")
        seen.add((key, path))
        if kind == "enum":
            options = item.get("options")
            if not isinstance(options, list) or not options or len(set(map(str, options))) != len(options):
                errors.append(f"{key}: enum 必须有非空且不重复的 options")
        weight = item.get("weight", 0)
        if not isinstance(weight, int) or isinstance(weight, bool) or weight < 0:
            errors.append(f"{key}: weight 必须是非负整数")
        if item.get("origin") != "catalog":
            errors.append(f"{key}: origin 必须为 catalog（只登记信息源直出字段）")
        stat = item.get("stat")
        if stat is not None and stat not in ALLOWED_STATS:
            errors.append(f"{key}: stat 必须为 group/number/skip 之一")

    # 派生字段独立成段：不改真源、不作为直出字段；source 必须指向已登记字段。
    declared = {str(f.get("key")) for f in fields if isinstance(f, dict)}
    derived = doc.get("derived") or []
    if not isinstance(derived, list):
        errors.append("derived 必须是数组")
    else:
        seen_derived: set[str] = set()
        for item in derived:
            if not isinstance(item, dict):
                errors.append("derived 含非对象项")
                continue
            key = str(item.get("key") or "")
            if not key:
                errors.append("derived 字段缺 key")
                continue
            if key in declared or key in seen_derived:
                errors.append(f"{key}: derived key 与直出字段重复或在段内重复")
            seen_derived.add(key)
            if item.get("type") != "number":
                errors.append(f"{key}: derived 字段类型固定为 number")
            if item.get("origin") != "derived":
                errors.append(f"{key}: derived 字段 origin 必须为 derived")
            rule = str(item.get("rule") or "")
            if rule not in ALLOWED_DERIVED_RULES:
                errors.append(f"{key}: derived rule 非法 {rule}")
            source = str(item.get("source") or "")
            if source not in declared:
                errors.append(f"{key}: derived source {source!r} 未登记")
            stat = item.get("stat")
            if stat is not None and stat not in ALLOWED_STATS:
                errors.append(f"{key}: stat 必须为 group/number/skip 之一")
    return errors


def _field_value(entry: dict, item: dict) -> tuple[bool, Any]:
    """从真源取值；返回 (是否存在, 原值)。"""
    key = str(item["key"])
    if item["path"] == "top":
        return (key in entry), entry.get(key)
    attrs = entry.get("attributes")
    if not isinstance(attrs, dict):
        return False, None
    return (key in attrs), attrs.get(key)


def _convert(raw: Any, kind: str, item: dict) -> tuple[Any, str | None]:
    """按类型转值；返回 (值, 问题说明或 None)。"""
    if kind == "text":
        return str(raw), None
    if kind == "multi":
        if isinstance(raw, list):
            return [str(x) for x in raw], None
        return [], "多选字段原值非数组，按空数组处理"
    if kind == "url":
        return str(raw), None
    if kind == "enum":
        value = str(raw)
        if value and value not in {str(x) for x in item.get("options") or []}:
            return value, f"单选值 {value!r} 不在封闭选项内"
        return value, None
    if kind == "date":
        value = str(raw)
        if value and not ISO_Z_RE.match(value):
            return value, f"日期值 {value!r} 非 ISO-8601 Z 格式"
        return value, None
    if kind == "number":
        value = str(raw).strip()
        if not value:
            return None, None
        if not NUM_RE.match(value):
            return None, f"数值字段原值 {value!r} 不可解析"
        number = float(value) if "." in value else int(value)
        return number, None
    if kind == "boolean":
        if isinstance(raw, bool):
            return raw, None
        return None, f"布尔字段原值 {raw!r} 非布尔"
    if kind == "relation":
        if isinstance(raw, list):
            return [str(x) for x in raw], None
        return [], "关联字段原值非 id 数组，按空数组处理"
    return None, f"未知类型 {kind}"


def derive_value(raw: Any, rule: str) -> tuple[Any, str | None]:
    """确定性归一：成功返回数值，空值返回 None，无法解析返回 (None, issue)。"""
    if raw is None or raw == "":
        return None, None
    value = str(raw).strip()
    if not value:
        return None, None
    if rule in ("ageMin", "ageMax"):
        match = AGE_RANGE_RE.match(value)
        if not match:
            return None, f"年龄区间 {value!r} 无法解析为起止年龄"
        return int(match.group(1 if rule == "ageMin" else 2)), None
    if rule == "termMonths":
        if value == "无":
            return 0, None
        match = TERM_MONTHS_RE.match(value)
        if not match:
            return None, f"合约期限 {value!r} 无法解析为月数"
        return int(match.group(1)), None
    return None, f"未知归一规则 {rule}"


def typed_view(entry: dict, registry: dict, *, strict: bool = False) -> dict:
    """把单条真源转成类型化视图，不修改入参。

    返回 {"id","fields","issues"}：
    - fields 只含注册字段，键为 field key（点号路径原样保留）。
    - issues 记录缺失必填、封闭选项越界、数值/日期/布尔解析失败。
    - strict=True 时 issues 非空抛 RegistryError；默认不抛，交调用方显式处理。
    """
    if not isinstance(entry, dict):
        raise RegistryError("typed_view: entry 必须是对象")
    fields: dict[str, Any] = {}
    issues: list[str] = []
    eid = str(entry.get("id") or "")

    for item in registry.get("fields") or []:
        key = str(item["key"])
        kind = str(item["type"])
        exists, raw = _field_value(entry, item)
        if not exists or raw is None or raw == "":
            if item.get("required"):
                issues.append(f"{eid}:{key}: 必填字段缺失")
            fields[key] = [] if kind in ("multi", "relation") else None
            continue
        value, problem = _convert(raw, kind, item)
        if problem:
            issues.append(f"{eid}:{key}: {problem}")
        fields[key] = value

    # 派生字段：从已转换的直出字段取值归一，结果写入 fields，绝不写真源 entry。
    for item in registry.get("derived") or []:
        key = str(item["key"])
        source = str(item.get("source") or "")
        raw = fields.get(source)
        value, problem = derive_value(raw, str(item.get("rule") or ""))
        if problem:
            issues.append(f"{eid}:{key}: {problem}")
        fields[key] = value

    if strict and issues:
        raise RegistryError("类型化失败：" + "; ".join(issues))
    return {"id": eid, "fields": fields, "issues": issues}


def typed_records(entries: list[dict], registry: dict, *, strict: bool = False) -> dict:
    """批量派生类型化产物；corpus_size 与实际行数一致。"""
    rows = [typed_view(e, registry, strict=strict) for e in entries]
    issues = [msg for row in rows for msg in row["issues"]]
    return {
        "_v": 1,
        "schema_version": "kb/typed-v1",
        "registry_schema": REGISTRY_SCHEMA,
        "tokenizer": "none",
        "corpus_size": len(rows),
        "records": rows,
        "issues": issues,
    }
