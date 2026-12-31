---
title: 项目概览
type: overview
status: active
updated: 2026-12-31
project: 文档驱动工作流
project_type: 文档驱动通用项目骨架（Agent Skill + MkDocs 文档站）
---

# 项目概览

## 项目定位

一个**可导出到任意项目的文档驱动骨架**：以 `docs/` 为唯一真源，提供四项基础能力——规范编辑文档、阅读开发文档推进项目、Git 管理（状态/漂移/原子提交/发布）、将自身导出（随项目改名复用）。项目类型不预设，接入具体项目时据此文件识别实际类型与技术栈。

## 基本信息

| 项 | 值 |
|---|---|
| 当前阶段 | 骨架已建立，可投入使用 |
| 能力载体 | `skills/doc-driven-workflow/SKILL.md`（Agent Skills 开放标准） |
| 跨工具入口 | `AGENTS.md` |
| 文档构建 | 本地仅严格校验到临时目录；`site/` 仅由 GitHub Actions 用 MkDocs 1.6.1 + Material 9.8.3 从 `docs/` 构建并部署 |
| 自动发布 | GitHub Actions（OIDC，`upload-pages-artifact` + `deploy-pages`） |
| 许可 | MIT |

## 边界与非目标

- **是**：文档规范、推进协议、校验脚本、文档站构建与发布配置。
- **不是**：特定业务代码、特定技术栈脚手架、厂商私有专家包元数据。

## 目录与入口

| 路径 | 职责 |
|---|---|
| `skills/doc-driven-workflow/` | 能力内核（SKILL.md、references、templates、scripts） |
| `docs/usage/` | 使用文档（Diátaxis 四象限） |
| `docs/dev/` | 开发文档（概览、路线图、规范、协议、Spec/Module/ADR） |
| `mkdocs.yml` / `requirements-docs.txt` | 文档站配置与固定依赖 |
| `.github/workflows/docs.yml` | 自动构建与发布 |
| `Makefile` | 本地常用命令 |

## 常用命令

```bash
make status      # 项目状态与建议下一步
make lint        # 文档规范校验
make git-status  # Git 工作区状态、漂移风险与提交建议
make build       # 本地严格校验，不产出 site/
make serve       # 本地预览
make export      # 将 Skill 自身导出为 dist/<name>.zip
```

## 接入新项目

用 `export_skill.py --to <目标项目> --with-scaffold` 导出本骨架 → 改 `AGENTS.md`、`docs/index.md`、本文件与 `mkdocs.yml` 中的项目名 → 按 [如何导出 Skill 并接入新项目](../usage/howto-export-skill.md) 与 [快速开始](../usage/tutorial-getting-started.md) 验证 → 按 [推进协议](development-protocol.md) 持续迭代。
