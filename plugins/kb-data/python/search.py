"""双池检索：bigram 打分 + 精确短语补强 + 倒排/线性双路径 + 零命中显式降级。
零第三方依赖；只返回元数据，绝不返回正文（两档读取的第一档）。
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

from paths import (
    add_source_root_arg,
    output_data_path,
    source_data_path,
    source_root_from_args,
)

WEIGHT_TITLE = 3
WEIGHT_TAG = 2
WEIGHT_SUMMARY = 1
FALLBACK_K = 5
INDEX_THRESHOLD = 20_000          # 语料达到此规模才启用倒排；阈值唯一真源
TOKENIZER = "bigram/strip-space/lower"
EXACT_BOOST = 10.0                # 精确短语只加权、不过滤，避免漏召回
FAQS_SCHEMA = "faqs/v1"
FAQ_INDEX_SCHEMA = "kb/faq-search-v1"
FAQ_TYPE = "faq"
KNOWLEDGE_INDEX_SCHEMA = "kb/knowledge-search-v1"
KNOWLEDGE_TYPE = "knowledge"


def normalize_text(text: str) -> str:
    """索引侧与查询侧共用口径：去空白 + 转小写。"""
    return "".join(ch for ch in str(text or "").lower() if not ch.isspace())


def bigrams(text: str) -> set[str]:
    """中文 bigram 切分；单字与完整串也保留，避免单词查询恒不命中。"""
    s = normalize_text(text)
    if not s:
        return set()
    if len(s) == 1:
        return {s}
    return {s[i:i + 2] for i in range(len(s) - 1)} | {s}


def coverage(needles: set[str], haystack: set[str]) -> float:
    if not needles:
        return 0.0
    return len(needles & haystack) / len(needles)


def score_item(item: dict, query_grams: set[str]) -> float:
    title = coverage(query_grams, bigrams(item.get("title", "")))
    tag_text = " ".join(str(t) for t in (item.get("tags") or []))
    tags = coverage(query_grams, bigrams(tag_text))
    summary = coverage(query_grams, bigrams(item.get("summary", "")))
    raw = title * WEIGHT_TITLE + tags * WEIGHT_TAG + summary * WEIGHT_SUMMARY
    all_segments = coverage(query_grams, bigrams(
        f"{item.get('title', '')} {tag_text} {item.get('summary', '')}"
    ))
    return raw * (0.5 + all_segments)


def load_all(root: Path, source_root: Path | None = None) -> tuple[list[dict], list[dict]]:
    entries: list[dict] = []
    articles: list[dict] = []
    for path in sorted(source_data_path("entries", root, source_root).glob("*.json")):
        doc = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(doc, list):
            entries.extend(doc)
    for path in sorted(output_data_path("articles", root).glob("*.json")):
        doc = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(doc, list):
            articles.extend(doc)
    return entries, articles


def load_index_doc(root: Path, name: str, schema: str = "kb/search-v1") -> dict | None:
    """只加载口径一致、版本兼容的索引；口径不符视为不存在，回退线性扫描。"""
    path = output_data_path(f"index/{name}", root)
    if not path.exists():
        return None
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    if not isinstance(doc, dict):
        return None
    if doc.get("tokenizer") != TOKENIZER or doc.get("schema_version") != schema:
        return None
    return doc


def load_faq_doc(root: Path, source_root: Path | None = None) -> dict | None:
    """FAQ 知识真源；schema 不符或损坏时显式视为不存在，不静默编造。"""
    path = source_data_path("faqs.json", root, source_root)
    if not path.exists():
        return None
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    if not isinstance(doc, dict) or doc.get("schema") != FAQS_SCHEMA:
        return None
    return doc


def faq_word_count(text: str) -> int:
    """与 build.py 同源口径：中文按字、英文按词。"""
    body = str(text or "")
    chinese = len(re.findall(r"[\u4e00-\u9fff]", body))
    words = len(re.findall(r"[A-Za-z0-9]+", body))
    return chinese + words


def faq_records_from_doc(doc: dict | None) -> list[dict]:
    """把 faqs/v1 展平成知识记录：问题进标题，答案进摘要（FAQ 无第二档正文）。"""
    if not isinstance(doc, dict) or doc.get("schema") != FAQS_SCHEMA:
        return []
    records: list[dict] = []
    for segment in doc.get("segments") or []:
        if not isinstance(segment, dict):
            continue
        segment_label = str(segment.get("label") or "").strip()
        for group in segment.get("groups") or []:
            if not isinstance(group, dict):
                continue
            group_label = str(group.get("label") or "").strip()
            for item in group.get("items") or []:
                if not isinstance(item, dict):
                    continue
                raw_id = str(item.get("id") or "").strip()
                question = str(item.get("question") or "").strip()
                answer = str(item.get("answer") or "").strip()
                if not raw_id or not question or not answer:
                    continue
                source = str(item.get("source") or segment.get("source") or "").strip()
                record = {
                    "id": f"faq:{raw_id}",
                    "type": FAQ_TYPE,
                    "title": question,
                    "tags": [x for x in (group_label, segment_label, source) if x],
                    "summary": answer,
                    "hot": 0,
                    "words": faq_word_count(answer),
                    "source": source,
                    "sourceUrl": str(item.get("sourceUrl") or segment.get("sourceUrl") or "").strip(),
                    "group": group_label,
                    "segment": segment_label,
                    "sourceId": str(item.get("sourceId") or "").strip(),
                }
                record["phrase"] = phrase_of(record)
                record["tokens"] = sorted(bigrams(record["phrase"]))
                records.append(record)
    return records


def load_faq_records(root: Path, source_root: Path | None = None) -> tuple[list[dict], bool]:
    """优先用预分词索引；索引缺失或口径不符时回退 faqs.json 线性展平。"""
    indexed = load_index_doc(root, "faq-records.json", FAQ_INDEX_SCHEMA)
    if indexed and isinstance(indexed.get("records"), list):
        return indexed["records"], True
    return faq_records_from_doc(load_faq_doc(root, source_root)), False


def load_knowledge_records(root: Path) -> tuple[list[dict], bool]:
    """knowledge 独立知识池：优先预分词索引，缺失则线性展平分片。

    只收 evidence=observed/inferred；missing 是草稿态，不进检索。
    """
    indexed = load_index_doc(root, "knowledge-records.json", KNOWLEDGE_INDEX_SCHEMA)
    if indexed and isinstance(indexed.get("records"), list):
        return [x for x in indexed["records"] if isinstance(x, dict)], True
    records: list[dict] = []
    out_dir = output_data_path("knowledge", root)
    if out_dir.exists():
        for path in sorted(out_dir.glob("*.json")):
            try:
                doc = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                continue
            if not isinstance(doc, list):
                continue
            for item in doc:
                if not isinstance(item, dict):
                    continue
                if str(item.get("evidence") or "") not in {"observed", "inferred"}:
                    continue
                record = dict(item)
                record.setdefault("type", KNOWLEDGE_TYPE)
                record.setdefault("hot", 0)
                record["phrase"] = phrase_of(record)
                record["tokens"] = sorted(bigrams(record["phrase"]))
                records.append(record)
    return records, False


def phrase_of(item: dict) -> str:
    """短语精确匹配字段：标题 + 标签 + 摘要；正文不进索引。"""
    tags = " ".join(str(t) for t in (item.get("tags") or []))
    return normalize_text(f"{item.get('title', '')} {tags} {item.get('summary', '')}")


def public_meta(item: dict, kind: str) -> dict:
    """只返回元数据：标题/标签/摘要/字数/热度；绝不返回正文。

    FAQ 例外：问答没有独立正文，答案本身就是第一档摘要，随结果一并返回。
    """
    meta = {
        "id": item.get("id"),
        "type": kind,
        "title": item.get("title"),
        "tags": item.get("tags") or [],
        "summary": item.get("summary"),
        "words": item.get("words", 0),
        "hot": item.get("hot", 0),
    }
    if kind == FAQ_TYPE:
        meta.update({
            "source": item.get("source", ""),
            "sourceUrl": item.get("sourceUrl", ""),
            "group": item.get("group", ""),
            "segment": item.get("segment", ""),
        })
    if kind == KNOWLEDGE_TYPE:
        meta.update({
            "evidence": item.get("evidence", ""),
            "topics": item.get("topics") or [],
            "source_refs": item.get("source_refs") or [],
        })
    return meta


def search(root: Path, query: str, kind: str = "all", k: int = 5,
           tag: str | None = None, threshold: int = INDEX_THRESHOLD,
           source_root: Path | None = None) -> dict:
    query_grams = bigrams(query)
    query_phrase = normalize_text(query)
    faq_indexed = False
    knowledge_indexed = False
    use_inverted = False
    if kind == FAQ_TYPE:
        # FAQ 是独立知识池：必须显式 --type faq，不并入 all，不污染主 records。
        faq_records, faq_indexed = load_faq_records(root, source_root)
        universe = [(FAQ_TYPE, x) for x in faq_records]
        pool = list(universe)
    elif kind == KNOWLEDGE_TYPE:
        # knowledge 独立知识池：显式 --type knowledge，不并入 all。
        knowledge_records, knowledge_indexed = load_knowledge_records(root)
        universe = [(KNOWLEDGE_TYPE, x) for x in knowledge_records]
        pool = list(universe)
    else:
        records_doc = load_index_doc(root, "records.json")
        inverted_doc = load_index_doc(root, "bigram.json") if records_doc else None
        use_inverted = bool(
            records_doc and inverted_doc
            and int(records_doc.get("corpus_size", 0)) >= threshold
            and int(inverted_doc.get("corpus_size", 0)) >= threshold
            and isinstance(inverted_doc.get("postings"), dict)
        )
        if use_inverted:
            by_id = {r["id"]: r for r in records_doc["records"] if isinstance(r, dict) and r.get("id")}
            ids: set[str] = set()
            for gram in query_grams:
                ids.update(str(x) for x in inverted_doc["postings"].get(gram, []))
            universe = [(str(r.get("type", "entry")), r) for r in by_id.values()]
            pool = [pair for pair in universe if str(pair[1].get("id")) in ids]
        else:
            entries, articles = load_all(root, source_root)
            universe = []
            if kind in ("entry", "all"):
                universe.extend(("entry", x) for x in entries)
            if kind in ("article", "all"):
                universe.extend(("article", x) for x in articles)
            pool = list(universe)

    if kind == FAQ_TYPE:
        allowed = {FAQ_TYPE}
    elif kind == KNOWLEDGE_TYPE:
        allowed = {KNOWLEDGE_TYPE}
    else:
        allowed = {"entry", "article"} if kind == "all" else {kind}
    def permitted(pair: tuple[str, dict]) -> bool:
        name, item = pair
        return name in allowed and (not tag or tag in (item.get("tags") or []))
    universe = [pair for pair in universe if permitted(pair)]
    pool = [pair for pair in pool if permitted(pair)]

    # 精确短语只加权、不过滤：避免 bigram 高召回漏掉专名查询
    exact_ids = {
        str(item.get("id")) for _, item in pool
        if query_phrase and query_phrase in phrase_of(item)
    }
    scored: list[tuple[float, dict, str]] = []
    for name, item in pool:
        score = score_item(item, query_grams)
        if score > 0:
            if str(item.get("id")) in exact_ids:
                score += EXACT_BOOST
            scored.append((score, item, name))
    scored.sort(key=lambda x: (-x[0], -int(x[1].get("hot") or 0), str(x[1].get("id"))))

    if kind == FAQ_TYPE:
        mode = "faq-index" if faq_indexed else "faq-linear"
    elif kind == KNOWLEDGE_TYPE:
        mode = "knowledge-index" if knowledge_indexed else "knowledge-linear"
    else:
        mode = "inverted" if use_inverted else "linear"
    if scored:
        return {
            "mode": "hit",
            "index_mode": mode,
            "exact_count": len(exact_ids),
            "total": len(scored),
            "items": [public_meta(item, name) for _, item, name in scored[:k]],
        }

    # 零命中：显式标记 fallback，绝不返回裸空数组伪装成命中
    fallback = list(universe)
    fallback.sort(key=lambda x: (-int(x[1].get("hot") or 0), str(x[1].get("id"))))
    return {
        "mode": "fallback",
        "index_mode": mode,
        "exact_count": len(exact_ids),
        "total": len(fallback),
        "items": [public_meta(item, name) for name, item in fallback[:min(k, FALLBACK_K)]],
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="双池检索（bigram + 显式降级）")
    parser.add_argument("query", help="检索词")
    parser.add_argument("--root", default=".", help="站点输出根目录")
    add_source_root_arg(parser)
    parser.add_argument("--type", choices=("entry", "article", "faq", "knowledge", "all"), default="all")
    parser.add_argument("--k", type=int, default=5)
    parser.add_argument("--tag", default=None)
    parser.add_argument("--threshold", type=int, default=INDEX_THRESHOLD,
                        help="倒排启用阈值（默认 20000）")
    args = parser.parse_args(argv)
    root = Path(args.root).resolve()
    result = search(
        root, args.query, args.type, args.k, args.tag,
        threshold=args.threshold,
        source_root=source_root_from_args(args, root),
    )
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
