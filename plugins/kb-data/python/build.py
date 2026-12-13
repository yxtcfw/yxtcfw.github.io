"""构建数据层：解析条目/FAQ/knowledge 真源 → 派生索引、typed、表格导出与 manifest。

零第三方依赖；不修改源真源；文章由 content 目录 Markdown 在前端构建期直读
（当前为 content/districe/*.md），不再进入 data/ 数据层。孤儿检查失败时阻断（非零退出码）。
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

from search import (
    INDEX_THRESHOLD,
    KNOWLEDGE_INDEX_SCHEMA,
    KNOWLEDGE_TYPE,
    TOKENIZER,
    bigrams,
    faq_records_from_doc,
    load_faq_doc,
    phrase_of,
)
from field_registry import load_registry, typed_records
from table_export import NDJSON_REL, TABLE_SCHEMA_REL, export_ndjson, export_schema
from paths import (
    add_source_root_arg,
    output_data_path,
    shard_path,
    source_data_path,
    source_root_from_args,
)

SCHEMA_VERSION = "kb/v1"


class BuildError(Exception):
    """构建期校验失败。"""


def load_json(path: Path, default: Any = None) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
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


def load_entries(root: Path, source_root: Path | None = None) -> list[dict]:
    entries: list[dict] = []
    for path in sorted(source_data_path("entries", root, source_root).glob("*.json")):
        doc = load_json(path, [])
        if isinstance(doc, list):
            entries.extend(doc)
    return entries


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def file_digest(path: Path) -> tuple[str, int]:
    """分片摘要与字节数：取数层据此校验完整性，摘要不符不降级。"""
    raw = path.read_bytes()
    return hashlib.sha256(raw).hexdigest(), len(raw)


def build_search_index(root: Path, entries: list[dict],
                       threshold: int = INDEX_THRESHOLD) -> tuple[dict, bool]:
    """构建期预分词：records.json 恒生成；倒排只在达到规模阈值时生成。

    正文不进索引 JSON；tokens 与查询侧共用 bigram/strip-space/lower 口径。
    语料只含条目；文章已迁出数据层，由 MD 在前端构建期直读。
    """
    records: list[dict] = []
    for item in entries:
        phrase = phrase_of(item)
        records.append({
            "id": item.get("id"),
            "type": "entry",
            "title": item.get("title", ""),
            "tags": item.get("tags") or [],
            "summary": item.get("summary", ""),
            "hot": item.get("hot", 0),
            "words": item.get("words", 0),
            "content_path": item.get("content_path"),
            "tokens": sorted(bigrams(phrase)),
            "phrase": phrase,
        })
    records_doc = {
        "_v": 1,
        "schema_version": "kb/search-v1",
        "tokenizer": TOKENIZER,
        "corpus_size": len(records),
        "records": records,
    }
    atomic_write_json(output_data_path("index/records.json", root), records_doc)

    inverted_path = output_data_path("index/bigram.json", root)
    if len(records) >= threshold:
        postings: dict[str, list[str]] = {}
        for record in records:
            for gram in record["tokens"]:
                postings.setdefault(gram, []).append(str(record["id"]))
        atomic_write_json(inverted_path, {
            "_v": 1,
            "schema_version": "kb/search-v1",
            "tokenizer": TOKENIZER,
            "corpus_size": len(records),
            "postings": postings,
        })
    elif inverted_path.exists():
        inverted_path.unlink()  # 语料回落到阈值以下，清理陈旧倒排，避免误用
    return records_doc, inverted_path.exists()


def build_faq_index(root: Path, source_root: Path | None = None) -> dict:
    """FAQ 独立知识索引：只派生 faq-records.json，不并入主 records.json。"""
    records = faq_records_from_doc(load_faq_doc(root, source_root))
    faq_doc = {
        "_v": 1,
        "schema_version": "kb/faq-search-v1",
        "tokenizer": TOKENIZER,
        "corpus_size": len(records),
        "records": records,
    }
    atomic_write_json(output_data_path("index/faq-records.json", root), faq_doc)
    return faq_doc


def load_knowledge(root: Path) -> list[dict]:
    """读取 knowledge 分片（真源为 data/knowledge-source/*.jsonl，分片由 knowledge_source 派生）。

    只收 observed/inferred；missing 草稿态进分片但不进检索索引。
    """
    items: list[dict] = []
    out_dir = output_data_path("knowledge", root)
    if not out_dir.exists():
        return items
    for path in sorted(out_dir.glob("*.json")):
        doc = load_json(path, [])
        if not isinstance(doc, list):
            continue
        for item in doc:
            if isinstance(item, dict) and str(item.get("evidence") or "") in {"observed", "inferred"}:
                items.append(dict(item))
    return items


def build_knowledge_index(root: Path) -> dict:
    """knowledge 独立检索索引：正文不进 JSON，预分词与查询侧共用 bigram 口径。"""
    records: list[dict] = []
    for item in load_knowledge(root):
        item.setdefault("type", KNOWLEDGE_TYPE)
        item.setdefault("hot", 0)
        phrase = phrase_of(item)
        records.append({
            "id": item.get("id"),
            "type": KNOWLEDGE_TYPE,
            "title": item.get("title", ""),
            "tags": item.get("tags") or [],
            "summary": item.get("summary", ""),
            "hot": item.get("hot", 0),
            "words": item.get("words", 0),
            "evidence": item.get("evidence", ""),
            "topics": item.get("topics") or [],
            "source_refs": item.get("source_refs") or [],
            "tokens": sorted(bigrams(phrase)),
            "phrase": phrase,
        })
    doc = {
        "_v": 1,
        "schema_version": KNOWLEDGE_INDEX_SCHEMA,
        "tokenizer": TOKENIZER,
        "corpus_size": len(records),
        "records": records,
    }
    atomic_write_json(output_data_path("index/knowledge-records.json", root), doc)
    return doc


def build_typed_index(root: Path, entries: list[dict], registry: dict) -> dict:
    """字段类型收敛投影：直出字段 + 确定性归一派生字段，真源字符串值不改。

    门禁：typed_records 汇总的 issues（必填缺失、枚举越界、数值/日期非法、
    归一失败）非空即构建失败——问题必须显式暴露，不留脏数据进派生层。
    """
    doc = typed_records(entries, registry)
    if doc.get("issues"):
        preview = "; ".join(str(x) for x in doc["issues"][:8])
        raise BuildError(f"类型化投影发现 {len(doc['issues'])} 处问题：{preview}")
    atomic_write_json(output_data_path("index/typed-records.json", root), doc)
    return doc


def build_table_export(root: Path, registry: dict, typed_doc: dict) -> tuple[dict, int]:
    """多维表格导出：建列 schema + 逐行 NDJSON，均为构建派生，不改真源。

    schema 从字段注册表派生，NDJSON 从 typed-records 派生；缺失值显式 null。
    返回 (schema 文档, NDJSON 行数)。
    """
    schema_doc = export_schema(registry)
    ndjson_text = export_ndjson(typed_doc)
    atomic_write_json(output_data_path("schema/table-schema.json", root), schema_doc)
    atomic_write_text(output_data_path("export/records.ndjson", root), ndjson_text)
    line_count = len([line for line in ndjson_text.splitlines() if line.strip()])
    return schema_doc, line_count


def run_build(root: Path, http_fn: Callable | None = None,
              index_threshold: int = INDEX_THRESHOLD,
              source_root: Path | None = None) -> dict:
    del http_fn  # 构建期零网络
    entries = load_entries(root, source_root)
    records_doc, has_inverted = build_search_index(root, entries, index_threshold)
    faq_doc = build_faq_index(root, source_root)
    registry = load_registry(root, source_root)
    typed_doc = build_typed_index(root, entries, registry)
    schema_doc, ndjson_lines = build_table_export(root, registry, typed_doc)
    knowledge_doc = build_knowledge_index(root)
    entry_paths = sorted(source_data_path("entries", root, source_root).glob("*.json"))
    if not entry_paths:
        raise BuildError("缺少条目真源分片 plugins/kb-data/data-source/entries/*.json")
    entry_shard = f"data/entries/{entry_paths[0].name}"
    shard_specs: list[tuple[str, Path, str, int]] = [
        (entry_shard, entry_paths[0], "entry", len(entries)),
        ("data/index/records.json", output_data_path("index/records.json", root),
         "index", records_doc["corpus_size"]),
        ("data/index/faq-records.json", output_data_path("index/faq-records.json", root),
         "faq-index", faq_doc["corpus_size"]),
        ("data/index/knowledge-records.json",
         output_data_path("index/knowledge-records.json", root),
         "knowledge-index", knowledge_doc["corpus_size"]),
        ("data/index/typed-records.json", output_data_path("index/typed-records.json", root),
         "typed-index", typed_doc["corpus_size"]),
        (TABLE_SCHEMA_REL, output_data_path("schema/table-schema.json", root),
         "table-schema", schema_doc["field_count"]),
        (NDJSON_REL, output_data_path("export/records.ndjson", root),
         "ndjson", ndjson_lines),
    ]
    if has_inverted:
        shard_specs.append(("data/index/bigram.json",
                            output_data_path("index/bigram.json", root),
                            "index", records_doc["corpus_size"]))
    shards = []
    for rel, actual, shard_type, count in shard_specs:
        digest, size = file_digest(actual)
        shards.append({
            "path": rel,
            "count": count,
            "type": shard_type,
            "sha256": digest,
            "size": size,
        })

    manifest = {
        "_v": 1,
        "schema_version": SCHEMA_VERSION,
        "built_at": utc_now(),
        "total_entries": len(entries),
        "total_faqs": faq_doc["corpus_size"],
        "total_knowledge": knowledge_doc["corpus_size"],
        "shards": shards,
    }
    atomic_write_json(output_data_path("manifest.json", root), manifest)
    return manifest


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="构建知识库数据层（条目/FAQ/知识点）")
    parser.add_argument("--root", default=".", help="站点输出根目录")
    add_source_root_arg(parser)
    args = parser.parse_args(argv)
    root = Path(args.root).resolve()
    source_root = source_root_from_args(args, root)
    try:
        manifest = run_build(root, source_root=source_root)
    except BuildError as exc:
        print(f"[build] 失败：{exc}", file=sys.stderr)
        return 2
    print(f"[build] OK：{manifest['total_entries']} 条目 / "
          f"{manifest['total_faqs']} FAQ / {manifest['total_knowledge']} 知识点")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
