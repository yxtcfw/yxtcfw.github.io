---
title: 推进协议摘要
type: reference
status: active
updated: 2026-12-31
---

# 推进协议摘要

完整协议见 `skills/doc-driven-workflow/references/advance-protocol.md`。

## 闭环

```
读状态（overview + roadmap + status 脚本）
  → 定任务（活跃 Spec 优先；无则先写 Spec）
  → 按文档实现（逐条满足 AC-xxx）
  → Sync 回写（模块文档 / 归档 Spec / 更新路线图与使用文档）
  → 校验（doc_lint + make build 本地严格校验 + 项目测试）
  → Git 原子提交 → push 触发 Pages 自动构建
```

## 判断表

| 情况 | 动作 |
|---|---|
| 有 `active` Spec | 直接实现 |
| 有新需求但无 Spec | 先写 Spec，确认后标 `active` |
| 仅修 bug / 补文档 | 轻量流：读模块文档 → 改 → Sync → 提交 |
| 文档与代码冲突 | 先确认以哪方为准，再同步 |
| 文档陈旧 | 跑 `make status` 定位，执行 Sync |

## Git 边界

提交/推送/改历史前须经用户确认；文档与代码同一次提交；提交信息遵循 Conventional Commits。
