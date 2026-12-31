---
title: 文档驱动工作流
type: index
status: active
updated: 2026-12-31
---

# 文档驱动工作流

**docs/ 是项目唯一真源**：AI 助手按规范编写使用文档与开发文档，阅读开发文档推进任意类型项目，用 Git 保持文档与实现自洽；推送到 GitHub 后自动构建本站并发布到 GitHub Pages。

## 30 秒了解

- 想用起来 → [快速开始教程](usage/tutorial-getting-started.md)
- 想改文档 → [如何编辑规范文档](usage/howto-edit-docs.md)
- 想推进项目 → [如何依据开发文档推进项目](usage/howto-advance-project.md)
- 想导出 Skill 或接入新项目 → [如何导出 Skill 并接入新项目](usage/howto-export-skill.md)
- 想查命令 → [命令与配置参考](usage/reference-commands.md)
- 想知道为何如此设计 → [文档驱动的设计理念](usage/explanation-doc-driven.md)
- 开发者入口 → [项目概览](dev/overview.md) · [路线图](dev/roadmap.md)

## 核心闭环

1. 写文档（Diátaxis 四象限 + Spec / Module / ADR）
2. 读开发文档推进项目（识别项目类型 → 按 Spec 验收标准实现）
3. 同步回写文档并校验（`doc_lint.py` + `make build`，本地不落盘 `site/`）
4. Git 管理（`git_manager.py` 只读诊断工作区与漂移，文档 + 代码 + 测试原子提交）
5. 推送默认分支 → GitHub Actions 构建 `site/` 并部署 GitHub Pages（产物只在 GitHub）
6. 导出复用（`export_skill.py` 将 Skill 自身导出到其它项目并随名改写）

!!! tip "通用协议，随项目走"
    能力以 Agent Skills 开放标准交付，配合 `AGENTS.md` 跨工具约定，可被 Claude Code、Codex、Cursor、GitHub Copilot、WorkBuddy 等读取；复制到新项目改个名即可复用。
