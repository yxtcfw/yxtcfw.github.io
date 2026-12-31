---
title: project_status 状态摘要
type: module
status: active
updated: 2026-12-31
---

# project_status 状态摘要

## 职责

读取 `docs/dev/` 中的概览、路线图、Spec、模块文档与 ADR，输出结构化状态摘要与建议下一步，供 AI 助手与人类快速进入项目上下文。

## 对外接口

| 参数 | 说明 |
|---|---|
| `--root PATH` | 项目根目录，默认当前工作目录 |
| `--json` | 以 JSON 输出，便于脚本消费 |
| `--stale-days N` | 判定文档陈旧的天数，默认 30 |

## 关键设计

- 仅依赖标准库；路线图任务从 `roadmap.md` 的 `- [ ]` / `- [x]` 复选框解析。
- 建议下一步优先级：待办路线图任务 → 活跃 Spec → 陈旧文档 Sync → 规划新 Spec。

## 依赖与边界

- 上游：`docs/dev/overview.md`、`roadmap.md`、`specs/`、`modules/`、`adr/`。
- 边界：只读，不修改任何文件；不解析项目源码。

## 已知问题

- 路线图任务与 Spec 的关联依赖人工在文本中保持清晰，脚本不做语义匹配。
