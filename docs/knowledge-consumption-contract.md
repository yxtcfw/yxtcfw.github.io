# knowledge 消费契约（对外 · skill 项目调用）

适用对象：独立 skill 项目（kb-facts / kb-compose / kb-distill / kb-faq 等消费端）。
本文件只定义 kb-project **暴露什么、怎么调用**，不规定 skill 内部实现；kb-project 不读取 skill 产物，skill 不回写 kb-project。

## 一、数据源与真源边界

- 条目数据：`plugins/kb-data/data-source/entries/*.json`，322 条，真源来自 catalog 采集器；每次全源采集成功后做全量快照替换。
- 条目详情：全源不落正文，不再产生 `data/content/details/<entry-id>.txt`；只保留 API 结构化字段 `attributes.spec.*` 与 flowcard 的 `attributes.detail.*`。
- FAQ 知识：`plugins/kb-data/data-source/faqs.json`，51 条，独立人工维护知识池，不并入主 records；仍可用 `--type faq` 单独检索。
- FAQ→knowledge 镜像：51 条 FAQ 已 1:1 迁到知识真源，均为 `evidence=observed`、`source_refs=[faq:<id>]`。FAQ 真源 `plugins/kb-data/data-source/faqs.json` 不变，两个池可分别消费，不互相回写。
- knowledge 真源：`plugins/kb-data/data-source/knowledge-source/*.jsonl`，一行一条 JSON 对象，由 skill 提炼、人工整理。**正文（短结论本身）随条目存于真源**——短知识点豁免「正文不进 JSON」铁律；该铁律仍适用于文章长文；条目详情只保留 API 结构化字段，不保留原文。
- knowledge 分片：`data/knowledge/*.json`，由 `process.py knowledge-source` 从真源派生；供检索与前端消费，消费端只读分片、不读真源。
- 构建派生索引：`data/index/records.json`（条目/文章）、`faq-records.json`、`knowledge-records.json`、`typed-records.json`。
- 多维表格导出：`data/schema/table-schema.json` + `data/export/records.ndjson`（322 行，缺失字段显式 null）。
- 版本与指纹：`data/manifest.json`，每个分片带 schema_version / sha256 / count；消费端应先比对 sha，不符不降级使用。

## 二、调用命令（第一档：只取元数据）

需要项目根路径 `--root <kb-project 绝对路径>`。全部零网络、只读。

```bash
# 条目 / 文章（主检索池，--type all 不含 FAQ 与 knowledge）
python plugins/kb-data/python/search.py "关键词" --root <root> --type all --k 5

# FAQ 独立知识池
python plugins/kb-data/python/search.py "关键词" --root <root> --type faq --k 5

# knowledge 独立知识池（含 51 条 FAQ 镜像，仍不并入 --type all）
python plugins/kb-data/python/search.py "关键词" --root <root> --type knowledge --k 5 --tag FAQ
```

返回 JSON 字段：`mode`（hit / fallback）、`index_mode`（linear / inverted / faq-index / faq-linear / knowledge-index / knowledge-linear）、`exact_count`、`total`、`items[]`。
`items[]` 只含元数据；knowledge 额外带 `evidence`、`topics`、`source_refs`。
**绝不返回正文**：条目无第二档正文；文章与 knowledge 走第二档按 id 读取。

## 三、第二档：按 id 读取正文

- 条目正文：全源不落正文，第二档对条目固定返回空文本；结构化字段已在第一档 `attributes` 中，不得编造原文。
- 文章正文：`content/<folder>/<slug>.md`（当前为 `content/districe/hebei-flowcard-20261209.md`），构建期由 content 路由直接读取 Markdown，不经过 data/articles、md_path 或独立文章元数据模块；旧 `content/articles/*.md` 约定已作废。
- knowledge 正文：`data/content/<id>.txt`，由 `data/knowledge/*.json` 的 `content_path` 定位；这是构建期从真源 `body` 派生的纯文本。旧 `body_md_path`（content/knowledge/*.md）已随真源迁移废弃，不再存在。
- `--type faq` 无第二档正文：答案在第一档 `summary` 已随结果返回；经 `--type knowledge` 命中 FAQ 镜像，按 `content_path` 读完整正文，不因摘要截断丢失。

## 四、三态标记（强制）

| 状态 | 含义 | 允许动作 |
|---|---|---|
| `observed` | 有条目元数据或结构化字段支撑，可定位 | 可陈述、可引用、可交下游 |
| `inferred` | 由 observed 推导，证据不直接覆盖 | 必须写出推导链，不得当 observed 用 |
| `missing` | 无证据或检索零命中 | 写 `[MISSING]`，如实说不知道，不得编造 |

- knowledge 池中的 `missing` 是草稿态：**不进检索索引、不进前端 getKnowledge()**，只在分片里有记录。
- `mode=fallback` 是热门降级，不是命中：只能标 inferred 或 missing，不得标 observed。
- 每条结论只能标一个状态，互斥。

## 五、失败出口（结构化）

skill 调用失败时返回 `{status: failed, stage, reason, kept}`：
- `stage`：失败的脚本与阶段（search / 第二档读取 / manifest 校验）。
- `reason`：原始错误摘要，密钥与凭据只露指纹。
- `kept`：已确认的 observed 片段与输入参数。
- `failed` / `skipped` / `passed` 必须区分；失败不伪装成功，不写半成品结论。

## 六、写入边界

- skill 项目**只读** kb-project 的 data/ 与 content/；需要写库、改配置、真实采集时停下，说明应走 kb-project 的治理命令。
- knowledge 由 skill 提炼、人工整理，产出**结构化 JSONL**（`plugins/kb-data/data-source/knowledge-source/*.jsonl`，字段见 `plugins/kb-data/data-source/schema/knowledge-source.schema.json`），经 `plugins/kb-data/python/process.py knowledge-source --apply` 显式派生分片与正文；默认 dry-run 零写盘。
- skill 产出契约：一行一条 JSON 对象，必填 `title/summary/body/evidence/slug/published_at`；`slug` 人工固定、决定 id；`evidence=inferred` 必填 `derivation`；不得写入 id/body_hash/content_path 等派生字段（additionalProperties=false）。
- FAQ 镜像迁移命令：`plugins/kb-data/python/process.py faq-to-knowledge --root <root> --date 2026-12-09 --apply`，直接产出 JSONL 真源，默认 dry-run。
- 旧 MD 链路（`content/knowledge/*.md` + `plugins/kb-data/python/process.py ingest-knowledge`）已废弃，仅保留兼容子命令；新知识点一律走 JSONL 真源。
- kb-project 不回写 skill 产物；单向数据流，多维表格只是导出视图。

## 七、稳定契约清单（skill 可依赖）

- 检索 CLI 与 `--type` 取值：`entry` / `article` / `faq` / `knowledge` / `all`。
- 真源路径：`plugins/kb-data/data-source/knowledge-source/*.jsonl`（知识点，一行一条）、`plugins/kb-data/data-source/entries/`、`plugins/kb-data/data-source/faqs.json`。
- 派生产物路径：站点 `data/knowledge/`、`data/content/`、`data/index/`、`data/export/`、`data/manifest.json`；文章随 content 目录层级输出，当前位于 `content/districe/*.md`。
- 索引路径：`data/index/records.json`、`faq-records.json`、`knowledge-records.json`、`typed-records.json`。
- 三态取值：`observed` / `inferred` / `missing`。
- knowledge 正文定位：分片记录 `content_path` → `data/content/<id>.txt`（旧 `body_md_path` 已废弃）。
- schema 路径：`plugins/kb-data/data-source/schema/knowledge-source.schema.json`（真源）、`plugins/kb-data/data-source/schema/knowledge.schema.json`（分片契约）。
- manifest 字段：`schema_version`、`shards[].sha256`、`shards[].count`、`total_entries` / `total_faqs` / `total_knowledge`。

任一契约变更须先改本文件并升版本号，禁止静默改路径或字段名。
