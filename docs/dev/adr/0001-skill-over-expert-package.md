---
title: ADR-0001：以 Skill 为能力内核而非厂商专家包
type: adr
status: active
updated: 2026-12-31
adr_id: "0001"
decision_date: 2026-12-31
decision_status: accepted
---

# ADR-0001：以 Skill 为能力内核而非厂商专家包

## 背景

项目基础能力是「协助编辑规范文档 + 阅读开发文档推进任意类型项目」，且「专家名称等会根据项目修改」。需要决定能力载体是厂商专家包还是开放 Skill。

## 决策

采用 **Agent Skills 开放标准**（`skills/doc-driven-workflow/SKILL.md`）作为唯一能力内核，配合 `AGENTS.md` 跨工具项目约定；不创建厂商私有专家包，也不导出专家包。

## 备选方案

### 方案 A：WorkBuddy 专家包（plugin.json + agents/ + avatars/ + 注册）

- 优点：可在「我的专家」展示人设、头像、分类与推荐提示词。
- 未采用原因：需为每个项目重新改 `agentName`、目录名、元数据并重新注册到全局市场；展示元数据对本能力价值低；绑定单一平台，违背通用协议与随项目改名的诉求。

### 方案 B：Skill 内核 + 可选导出专家包

- 优点：兼顾通用与平台展示。
- 未采用原因：用户明确选择「纯 Skill，不要专家包导出」，避免多余脚本与维护面。

## 后果与缓解

- 正面：随仓库版本化、跨 40+ AI 客户端可用、改名只需改目录与 frontmatter。
- 负面：不在 WorkBuddy 专家中心形成独立卡片。缓解：通过 `AGENTS.md` 与 `SKILL.md` 在仓库内自动加载。

## 状态与替代记录

- 状态：`accepted`
- 替代记录：无
