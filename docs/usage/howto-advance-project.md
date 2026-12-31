---
title: 如何依据开发文档推进项目
type: howto
status: active
updated: 2026-12-31
---

# 如何依据开发文档推进项目

适用场景：接手一个项目、继续未完成任务、或让 AI 助手「按文档往下做」。与项目类型无关（网站、小程序、CLI、库、内容项目等均适用）。

## 步骤

1. **读状态**：运行 `make status`，再读 [项目概览](../dev/overview.md)、[路线图](../dev/roadmap.md) 与 [推进协议](../dev/development-protocol.md)。
2. **定任务**：优先取 `status: active` 的 Spec，按其中 `AC-xxx` 验收标准实施；无活跃 Spec 时先为新需求写 Spec 并与用户确认。
3. **按文档实现**：改代码前先读 `docs/dev/modules/` 中对应模块文档；架构取舍先写 ADR。
4. **同步回写**：更新模块文档 → 归档 Spec → 更新路线图与概览 → 必要时更新使用文档与导航。
5. **校验并提交**：`make lint && make build` 及项目自身测试通过后，原子提交。

## 常见变体

- **小改动**：可跳过 Spec，直接「读模块文档 → 实现 → Sync → 原子提交」。
- **文档与代码冲突**：先向用户确认以哪一方为准，再同步另一方，不擅自覆盖。
- **需求不清**：先写 Spec 草稿列出开放问题，等确认后再标 `active`。

## 验证

`make status` 中路线图已完成对应条目、活跃 Spec 已归档、`make lint` 与 `make build` 均通过。

## 相关

- 完整协议：[推进协议](../dev/development-protocol.md)
- 提交规范：`skills/doc-driven-workflow/references/git-workflow.md`
