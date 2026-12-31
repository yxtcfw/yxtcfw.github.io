# 文档规范

本规范融合 Diátaxis 四象限（docs/usage）与文档驱动开发（docs/dev），适用于本项目及采用本 Skill 的任意项目。

## 一、目录与职责

```
docs/
├── index.md                 # 站点首页：30 秒说清项目是什么、给谁用、去哪看
├── usage/                   # 使用文档（面向使用者，Diátaxis 四象限）
│   ├── tutorial-*.md        # 教程：以学习为导向，带读者完成一次完整实践
│   ├── howto-*.md           # 操作指南：以目标为导向，假设读者已会基础操作
│   ├── reference-*.md       # 参考：以信息为导向，穷举、客观、无观点
│   └── explanation-*.md     # 解释：以理解为导向，讲清为什么与背景
└── dev/                     # 开发文档（面向推进者，文档驱动开发）
    ├── overview.md          # 项目概览：类型、技术栈、边界、仓库入口
    ├── roadmap.md           # 路线图：阶段、优先级、当前进度
    ├── specs/               # Spec：临时性，开发前写，验收后可归档
    ├── modules/             # Module Doc：持久性，描述系统现状与设计理由
    └── adr/                 # ADR：架构决策记录，编号递增、不可改写已接受记录
```

## 二、Diátaxis 四象限判定

| 类型 | 回答的问题 | 读者状态 | 写作要点 | 禁止 |
|---|---|---|---|---|
| 教程 tutorial | 「能带我学会 X 吗？」 | 零基础、要动手 | 每一步都可复现，从最小成功出发，逐步加深，只讲怎么做不讲为什么 | 塞入大量原理、跳过步骤 |
| 操作指南 how-to | 「如何完成 X？」 | 已具备基础能力 | 标题用「如何 + 动词 + 对象」，聚焦目标，给出不同场景的分支路径 | 从零科普概念 |
| 参考 reference | 「X 是什么？」 | 查信息 | 结构与实现/配置一一对应，穷举字段、默认值、错误码，客观陈述 | 加入 opinion、教程步骤 |
| 解释 explanation | 「为什么是这样？」 | 想理解 | 讨论取舍、历史、背景与替代方案，允许发散与比较 | 混入操作步骤 |

**判不准时**：先问「读者读完后是要学会、要完成任务、要查参数，还是要理解原因」，再落位；一篇文档只选一种。

## 三、Frontmatter 规范

所有 `docs/` 下的 Markdown 文件必须包含 YAML frontmatter：

```yaml
---
title: 文档标题
type: tutorial | howto | reference | explanation | overview | roadmap | spec | module | adr | index
status: draft | active | deprecated | archived
updated: YYYY-MM-DD
owner: 维护者或角色（可选）
tags: [标签1, 标签2]（可选）
---
```

- `status` 流转：`draft → active → deprecated → archived`；Spec 完成后改为 `archived` 并保留。
- `updated` 在每次实质内容变更后更新为当天日期。
- ADR 额外包含 `adr_id`、`decision_date`、`decision_status: proposed | accepted | deprecated | superseded`。

## 四、正文骨架

- **使用文档**：`# 标题` → 一句话说明适用对象与场景 → 正文（按象限写作规则）→ 相关链接 →（教程/指南）验证步骤。
- **Spec**：`## 背景与目标` → `## 范围与非目标（明确排除项）` → `## 需求规则（BR-001 编号，用 WHEN…THEN…）` → `## 验收标准（AC-001 可验证）` → `## 约束与风险` → `## 开放问题`。禁止模糊词（「应该」「可能」「通常」），禁止在 Spec 中解释设计理由。
- **Module Doc**：`## 职责` → `## 对外接口` → `## 关键设计` → `## 依赖与边界` → `## 已知问题`。
- **ADR**：`## 背景` → `## 决策` → `## 备选方案（至少 2 个真实方案及否决理由）` → `## 后果与缓解` → `## 状态与替代记录`。编号 `0001-xxx.md` 递增，已 `accepted` 的 ADR 不修改，变更发新 ADR 并标记 `superseded`。

## 五、链接与导航

- 文档之间一律使用**相对链接**（如 `../dev/specs/0001-example.md`），避免绝对路径与站点域名，便于本地与 GitHub Pages 一致渲染。
- 新增、重命名、移动文档后必须同步更新 `mkdocs.yml` 的 `nav`，确保无孤立页面、无失效条目。
- 图片与静态资源放在 `docs/assets/`，同样用相对路径引用。

## 六、校验清单

提交前逐项确认：

1. frontmatter 齐全且 `type`/`status` 取值合法。
2. 一篇文档未混写多个 Diátaxis 象限。
3. 所有相对链接指向存在的文件。
4. `mkdocs.yml` 的 `nav` 覆盖全部页面。
5. `python3 skills/doc-driven-workflow/scripts/doc_lint.py` 通过。
6. `make build`（本地严格构建校验到临时目录，不产出 `site/`）无警告无错误。

运行 `doc_lint.py --fix-nav` 可自动把缺失页面补入 `nav`（不会删除已有条目）。
