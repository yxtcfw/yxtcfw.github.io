---
title: 快速开始：让文档驱动你的项目
type: tutorial
status: active
updated: 2026-12-31
---

# 快速开始：让文档驱动你的项目

本教程带你从零完成一次「装好环境 → 看懂状态 → 改一篇文档 → 本地严格校验」的完整实践，预计 10 分钟。`site/` 文档站只在 GitHub Actions 中构建并部署，本地不生成、不提交。

## 前置条件

- Python 3.10+
- Git（用于版本管理与后续发布）

## 步骤 1：安装依赖

```bash
python3 -m pip install -r requirements-docs.txt
```

预期结果：`mkdocs --version` 正常输出，且 `mkdocs-material` 已安装。

## 步骤 2：查看项目状态

```bash
make status
```

预期结果：输出项目名称、类型、Spec / 模块文档 / ADR 数量、路线图进度，以及「建议下一步」。这就是 AI 助手阅读开发文档的入口。

## 步骤 3：按规范修改一篇文档

打开 `docs/usage/howto-edit-docs.md`，按 [编辑指南](howto-edit-docs.md) 修改任意一段，然后校验：

```bash
make lint
```

预期结果：`0 error(s)`。若提示页面未登记在导航，运行 `python3 skills/doc-driven-workflow/scripts/doc_lint.py --fix-nav` 自动补齐。

## 步骤 4：本地严格校验（不产出 `site/`）

```bash
make build     # 严格构建到系统临时目录，用完即删，本地不生成 site/
make serve     # 可选：本地预览 http://127.0.0.1:8000（内部用临时目录，不写 site/）
```

预期结果：`make build` 以退出码 0 结束，项目根没有 `site/` 目录；`make serve` 时浏览器打开 <http://127.0.0.1:8000> 能看到刚修改的内容。

## 验证

执行 `make lint && make build`，两条命令均以退出码 0 结束，且不存在 `site/` 目录。文档站 `site/` 由推送后的 GitHub Actions 构建并部署到 GitHub Pages。

## 下一步

- 要完成具体编辑任务 → [如何编辑规范文档](howto-edit-docs.md)
- 要依据开发文档推进功能 → [如何依据开发文档推进项目](howto-advance-project.md)
- 要理解这套做法的理由 → [文档驱动的设计理念](explanation-doc-driven.md)
