---
title: 命令与配置参考
type: reference
status: active
updated: 2026-12-31
---

# 命令与配置参考

## Makefile 目标

| 命令 | 说明 |
|---|---|
| `make status` | 运行 `project_status.py`，输出文档状态与建议下一步 |
| `make lint` | 运行 `doc_lint.py`，校验 frontmatter、导航与相对链接 |
| `make check` / `make build` | 本地严格构建校验到系统临时目录并清理，**不产出 `site/`**（`site/` 仅由 GitHub Actions 构建） |
| `make serve` | 启动本地预览服务器（<http://127.0.0.1:8000>，内部用临时目录，不写 `site/`） |
| `make git-status` | 运行 `git_manager.py status`，检查工作区、漂移与提交建议 |
| `make export` | 运行 `export_skill.py`，导出 `dist/<name>.zip` |

## Skill 脚本

| 脚本 | 参数 | 说明 |
|---|---|---|
| `skills/doc-driven-workflow/scripts/doc_lint.py` | `--root PATH`、`--fix-nav`、`--quiet` | 校验文档规范；`--fix-nav` 用 PyYAML 补齐导航 |
| `skills/doc-driven-workflow/scripts/project_status.py` | `--root PATH`、`--json`、`--stale-days N` | 输出项目状态摘要；默认 30 天判陈旧 |
| `skills/doc-driven-workflow/scripts/git_manager.py` | `status` / `drift` / `suggest`、`--root PATH`、`--json`、`--type`、`--scope` | 只读诊断 Git 状态与文档漂移、生成提交建议 |
| `skills/doc-driven-workflow/scripts/export_skill.py` | `--to DIR`、`--archive PATH`、`--name NAME`、`--project-name NAME`、`--with-scaffold`、`--force`、`--dry-run`、`--root PATH` | 将 Skill 自身导出为目录或标准分发 zip |

## Frontmatter 字段

| 字段 | 必填 | 取值 |
|---|---|---|
| `title` | 是 | 文档标题 |
| `type` | 是 | `index` / `tutorial` / `howto` / `reference` / `explanation` / `overview` / `roadmap` / `spec` / `module` / `adr` |
| `status` | 是 | `draft` / `active` / `deprecated` / `archived` |
| `updated` | 是 | `YYYY-MM-DD` |
| `owner` | 否 | 维护者或角色 |
| `tags` | 否 | 标签列表 |
| `adr_id` / `decision_date` / `decision_status` | ADR 专用 | 编号 / 决策日期 / `proposed` / `accepted` / `deprecated` / `superseded` |

## MkDocs 关键配置

| 键 | 当前值 | 说明 |
|---|---|---|
| `docs_dir` | `docs` | 文档真源目录 |
| `site_dir` | `site` | 构建产物目录 |
| `theme.name` | `material` | Material for MkDocs 主题 |
| `theme.features` | 含 `navigation.footer` | 页脚「上一页 / 下一页」按 `nav` 顺序翻页，中文文案由 `language: zh` 提供 |
| `plugins` | `search` | 内置全站搜索（支持中文） |
| `markdown_extensions` | `admonition`, `toc`, `tables`, `pymdownx.*` | 提示块、目录、表格、代码高亮等 |

## 环境变量与依赖

依赖版本固定在 `requirements-docs.txt`，本地与 GitHub Actions 使用同一份文件。
