---
title: 如何编辑规范文档
type: howto
status: active
updated: 2026-12-31
---

# 如何编辑规范文档

适用场景：新增、修改、审查 `docs/` 下的使用文档或开发文档。假设你已了解 [快速开始](tutorial-getting-started.md)。

## 步骤

1. **判定类型**：按 [文档规范](../dev/document-conventions.md) 确定属于 Diátaxis 哪一象限，或 Spec / Module Doc / ADR；一篇文档只承担一种职能。
2. **复制模板**：从 `skills/doc-driven-workflow/assets/templates/` 复制对应模板到目标目录，替换占位符。
3. **填写 frontmatter**：补齐 `title`、`type`、`status`、`updated`（YYYY-MM-DD）；ADR 另填 `adr_id`、`decision_date`、`decision_status`。
4. **登记导航**：在 `mkdocs.yml` 的 `nav` 中加入新页面；相对链接引用其他文档。
5. **校验与构建**：
   ```bash
   python3 skills/doc-driven-workflow/scripts/doc_lint.py
   make build    # 本地严格校验，不产出 site/
   ```
6. **原子提交**：文档变更与相关代码/测试在同一 commit 提交，遵循 Conventional Commits。

## 常见变体

- **归档 Spec**：将 `status` 改为 `archived`，在文末补实现日期与 commit/PR，不删除文件。
- **架构决策变更**：不改写已 `accepted` 的 ADR，新建下一编号 ADR，并将旧 ADR 标为 `superseded`。
- **忘记登记导航**：运行 `python3 skills/doc-driven-workflow/scripts/doc_lint.py --fix-nav` 自动补齐（需 PyYAML）。

## 验证

`doc_lint.py` 输出 `0 error(s)`，且 `make build`（本地严格校验）无警告无错误；`site/` 不落盘。

## 相关

- 字段与写作规则：[命令与配置参考](reference-commands.md)
- 为何这样组织 → [文档驱动的设计理念](explanation-doc-driven.md)
