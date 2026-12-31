---
title: 文档规范摘要
type: reference
status: active
updated: 2026-12-31
---

# 文档规范摘要

本页是开发侧速查；完整规范见 `skills/doc-driven-workflow/references/doc-spec.md`。

## 目录分工

- `docs/usage/`：教程 / 操作指南 / 参考 / 解释（Diátaxis 四象限）
- `docs/dev/`：概览、路线图、Spec、Module Doc、ADR、本规范

## Frontmatter 必填

`title`、`type`、`status`、`updated`（YYYY-MM-DD）。`type` 取值见 [命令与配置参考](../usage/reference-commands.md)。

## 关键铁律

1. 一篇文档只承担一种 Diátaxis 职能。
2. 所有内部链接用相对路径；新增页面登记 `mkdocs.yml` 的 `nav`。
3. Spec 含可验证 `AC-xxx` 与明确排除项；Module Doc 描述现状；ADR 记录决策与备选方案。
4. 已 `accepted` 的 ADR 不改写，以新 ADR 取代。
5. 提交前运行 `make lint` 与 `make build`（本地严格校验，不产出 `site/`）。
