---
title: doc_lint 校验器
type: module
status: active
updated: 2026-12-31
---

# doc_lint 校验器

## 职责

校验 `docs/` 下所有 Markdown 文档的规范符合性，并核对 `mkdocs.yml` 导航同步；不修改文档，除非显式传入 `--fix-nav`。

## 对外接口

| 参数 | 说明 |
|---|---|
| `--root PATH` | 项目根目录，默认当前工作目录 |
| `--fix-nav` | 用 PyYAML 把缺失页面补入 nav |
| `--quiet` | 仅输出错误与汇总 |

退出码：0 表示无错误；1 表示校验失败；2 表示 `--fix-nav` 缺少 PyYAML。

## 关键设计

- 仅依赖 Python 标准库解析 frontmatter、链接与 nav，保证在任意环境可直接运行。
- 链接解析支持相对路径、目录 `index.md`、锚点与查询串；跳过 http(s)/mailto/tel。
- 检查项：frontmatter 必填字段、type/status 枚举、updated 日期格式、失效链接、nav 覆盖与失效目标。

## 依赖与边界

- 上游：`docs/` 与 `mkdocs.yml`。
- 边界：不做 Markdown 语法渲染校验（由 `make build` 本地严格校验负责）。

## 已知问题

- `--fix-nav` 依赖 PyYAML，且会重排 `mkdocs.yml` 格式；日常优先手工维护 nav。
