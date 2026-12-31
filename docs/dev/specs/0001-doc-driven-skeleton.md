---
title: Spec 0001：文档驱动骨架
type: spec
status: archived
updated: 2026-12-31
---

# Spec 0001：文档驱动骨架

## 背景与目标

建立一套可复制到任意项目的文档驱动骨架，使 AI 助手能按规范编辑文档、阅读开发文档推进项目，并在推送 GitHub 后自动构建文档站。

## 范围与非目标

**包含**：Skill 内核、docs 示例文档、校验/状态脚本、MkDocs 构建与 GitHub Actions 自动发布。

**明确排除**：具体业务功能代码、特定技术栈脚手架、厂商私有专家包元数据与注册。

## 业务规则

- **BR-001**：WHEN 新增或修改 docs/ 文档 THEN 必须具备合法 frontmatter、相对链接并登记于 mkdocs.yml nav。
- **BR-002**：WHEN 文档发生变更 THEN 提交前必须通过 `doc_lint.py` 与 `make build`（本地严格校验，不产出 `site/`）。
- **BR-003**：WHEN 推送默认分支 THEN GitHub Actions 自动构建 `site/` 并部署 GitHub Pages。

## 验收标准

- **AC-001**：`python3 skills/doc-driven-workflow/scripts/doc_lint.py` 输出 `0 error(s)`。
- **AC-002**：`make build` 本地严格构建校验成功且不产出 `site/`；GitHub Actions 构建产出 `site/index.html`。
- **AC-003**：`project_status.py` 输出项目状态与建议下一步。
- **AC-004**：`.github/workflows/docs.yml` 使用 OIDC 权限（`pages: write`、`id-token: write`）并构建 `site/`。
- **AC-005**：`SKILL.md` frontmatter 符合 Agent Skills 开放标准，含 `name` 与 `description`。

## 接口与数据结构

见 [命令与配置参考](../../usage/reference-commands.md)。

## 约束与风险

- Material for MkDocs 关键维护至 2027-05-05，需关注 Zensical 迁移。
- GitHub Pages 首次部署前需在仓库 Settings 将 Source 设为 GitHub Actions。

## 开放问题

无。

---

实现记录：2026-12-31 完成骨架搭建与本地校验。
