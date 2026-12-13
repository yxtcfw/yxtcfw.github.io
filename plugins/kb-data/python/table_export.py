"""多维表格导出：从字段注册表与类型化投影派生建列 schema 与逐行 NDJSON。

纪律（v2 字段类型收敛 / D1-B）：
- 只消费 D1-A 的 field-registry.json 与 typed-records.json，不改二者。
- schema 只列注册字段；正文、脚本推断字段、内部元数据一律不进。
- NDJSON 每行一条扁平记录，键为 field key（点号路径原样保留）；
  缺失字段显式写 null，不省略、不伪造、不推断。
- 纯函数：不写盘、不改入参、零第三方依赖、默认零网络。
"""
from __future__ import annotations

import json
from typing import Any

SCHEMA_VERSION = "kb/table-schema-v1"
TABLE_SCHEMA_REL = "data/schema/table-schema.json"
NDJSON_REL = "data/export/records.ndjson"


def export_schema(registry: dict) -> dict:
    """从字段注册表派生多维表格建列文档，不修改入参。

    输出字段逐项带 key/type/label/storage/required，enum 附封闭 options，
    有 note 的字段透传说明；excluded 项不进列定义。
    """
    if not isinstance(registry, dict):
        raise TypeError("export_schema: registry 必须是对象")
    types = registry.get("types") or {}
    fields: list[dict[str, Any]] = []
    for item in registry.get("fields") or []:
        key = str(item.get("key") or "")
        kind = str(item.get("type") or "")
        if not key or not kind:
            continue
        col: dict[str, Any] = {
            "key": key,
            "type": kind,
            "label": str(item.get("label") or key),
            "storage": str((types.get(kind) or {}).get("storage") or kind),
            "required": bool(item.get("required")),
        }
        if kind == "enum":
            col["options"] = [str(x) for x in (item.get("options") or [])]
        stat = item.get("stat")
        if stat is not None:
            col["stat"] = str(stat)
        note = item.get("note")
        if note:
            col["note"] = str(note)
        fields.append(col)

    # 派生列：独立登记、类型为数值、与直出字段一样带 stat，供统计视图统一消费。
    for item in registry.get("derived") or []:
        if not isinstance(item, dict):
            continue
        key = str(item.get("key") or "")
        if not key:
            continue
        col: dict[str, Any] = {
            "key": key,
            "type": "number",
            "label": str(item.get("label") or key),
            "storage": str((types.get("number") or {}).get("storage") or "number"),
            "required": False,
            "origin": "derived",
            "source": str(item.get("source") or ""),
            "stat": str(item.get("stat") or "number"),
        }
        note = item.get("note")
        if note:
            col["note"] = str(note)
        fields.append(col)
    return {
        "_v": 1,
        "schema_version": SCHEMA_VERSION,
        "registry_schema": str(registry.get("schema") or ""),
        "type_limit": registry.get("type_limit"),
        "field_count": len(fields),
        "fields": fields,
    }


def export_ndjson(typed_doc: dict) -> str:
    """从类型化投影派生 NDJSON 文本，不修改入参。

    每条记录一行、字段扁平；缺失字段的 null 原样输出以对齐列。
    返回文本（末尾带换行），写盘由调用方用原子写完成。
    """
    if not isinstance(typed_doc, dict):
        raise TypeError("export_ndjson: typed_doc 必须是对象")
    lines: list[str] = []
    for record in typed_doc.get("records") or []:
        fields = record.get("fields")
        row: dict[str, Any] = dict(fields) if isinstance(fields, dict) else {}
        if "id" not in row:
            row["id"] = str(record.get("id") or "")
        lines.append(json.dumps(row, ensure_ascii=False, separators=(",", ":")))
    return "\n".join(lines) + ("\n" if lines else "")
