# 检索选型决策记录（M2）

- 时间：2026-12-07
- 依据：`outputs/ima-kb-driven-project-v1-analysis-20261207.md` §检索纪律；`outputs/kb-driven-mature-projects-research-20261207.md` §2.3 / §2.4
- 状态：**本批只落数据层契约与 Skill 侧检索**；前端接入在 M3，本批不建 Astro、不引第三方 JS。

---

## 一、三侧分工（不混用）

| 消费侧 | 方案 | 输入 | 理由 |
|---|---|---|---|
| 前端文章/正文广搜 | **Pagefind 1.6.0** | Astro 构建产物 | 实测 34 组中文查询 32/34 正确；1.5.2 仅 21/34，且「还原」误召回 40 篇。1.6.0 内置分词即可，**不做预分词**（预分词反降到 28/34） |
| 前端条目/FAQ 记录集 | **MiniSearch + 构建期 bigram 预分词** | `data/index/records.json` | MiniSearch 默认按空白分词，中文整句成一个 token；构建期预分词后可正确召回 |
| Skill / 本地脚本 | **`plugins/kb-data/python/search.py` bigram 打分 + 显式 fallback** | `plugins/kb-data/data-source/entries/*.json` 或 `data/index/` 倒排索引 | Python 标准库、零依赖；先返回元数据，全文按 `content_path` 二次读取 |

**不采用**：FlexSearch（本轮规模用不上，>5 万条再评估）；embedding / 向量检索（向量约 13MB，与零依赖冲突）；第三方中文分词库（引入 jieba 等违反零依赖）。

---

## 二、索引纪律

1. **索引侧与查询侧同一分词口径**：统一为 `bigram/strip-space/lower`（去空白、转小写、取相邻二字，单字保留）。口径写成 `data/index/records.json` 的 `tokenizer` 字段，查询侧先校验，口径不符不加载索引。
2. **正文不进索引 JSON**：`records.json` 只含 `id / type / title / tags / summary / hot / words / content_path / tokens / phrase`。`phrase` 是标题+标签+摘要的归一化串，用于短语精确匹配；正文仍只在 `data/content/*.txt`，按 `content_path` 二次读取。
3. **2 万条阈值**：语料 < 20,000 条时**不建倒排**，Skill 侧线性扫描（中文 bigram 索引膨胀约为英文 2.3 倍，10 万文档约 424 万倒排项）。达到阈值才生成 `data/index/bigram.json`；低于阈值时清理陈旧倒排，避免误用。阈值常量只在 `plugins/kb-data/python/search.py::INDEX_THRESHOLD` 定义一次。
4. **精确短语补强**：bigram 高召回会带入噪声（如「存在」命中无关摘要）。查询串原样归一化后做子串匹配，命中者加权排在前面；这是召回后的**排序补强**，不是过滤，避免漏召回。
5. **零命中显式降级**：无命中返回 `mode=fallback` 热门 3–5 条，绝不返回裸空数组或伪装命中；同时报告 `index_mode`（linear / inverted）便于排查。
6. **打分饱和项保留**：`raw * (0.5 + all_segments)` 中的 `0.5 +` 防止「一个词复读机」霸榜，不删除。

---

## 三、产物契约

| 文件 | 何时生成 | 内容 | 消费方 |
|---|---|---|---|
| `data/index/records.json` | 每次 build | 预分词记录数组 + tokenizer 口径 + 语料数 | 前端 MiniSearch（M3）、Skill 侧精确短语层 |
| `data/index/bigram.json` | 语料 ≥ 20,000 | gram → id 列表的倒排 | Skill 侧 `search.py`（M2 已支持） |
| `data/content/*.txt` | 每次 build | MD 正文纯文本 | 两档读取第二档，按 `content_path` 取 |

以上索引均为派生产物，纳入 manifest 分片并带 `sha256` / `size`，由 M1 取数层统一校验。

---

## 四、验收口径

- 同一分词口径下，线性路径与倒排路径对同一查询返回一致的相关条目集合；
- 精确短语（如 `STM32`、`限宽墩` 这类专名）命中时排序靠前；
- 阈值以下无 `bigram.json`，阈值以上生成且 `search.py` 报告 `index_mode=inverted`；
- 零命中仍 `mode=fallback`，索引存在与否不改变该语义；
- 索引 JSON 中无任何正文字段或正文片段。
