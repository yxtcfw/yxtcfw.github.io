---
title: ADR-0002：MkDocs Material + GitHub Pages OIDC 自动发布
type: adr
status: active
updated: 2026-12-31
adr_id: "0002"
decision_date: 2026-12-31
decision_status: accepted
---

# ADR-0002：MkDocs Material + GitHub Pages OIDC 自动发布

## 背景

需要把 `docs/` 自动构建成 `site/` 文档站，并在推送到 GitHub 后自动发布；要求功能完善、本地与 CI 构建一致、仓库干净。

## 决策

- 主题采用 **Material for MkDocs 9.8.3**（约 78.3% 公开 MkDocs 站点使用，内置搜索、暗色模式、代码标注、社交卡片等），版本锁在 `requirements-docs.txt`。
- 发布采用 GitHub 官方 **OIDC Actions 流水线**：`mkdocs build --strict` → `actions/upload-pages-artifact@v3` → `actions/deploy-pages@v4`，权限仅 `pages: write` + `id-token: write`。

## 备选方案

### 方案 A：MkDocs 内置 readthedocs 主题

- 优点：零额外依赖。
- 未采用原因：功能较弱（搜索、暗色、导航体验有限），不满足「功能完善的主题」要求。

### 方案 B：`mkdocs gh-deploy --force` 或 `peaceiris/actions-gh-pages`

- 优点：配置简单，gh-pages 分支便于 PR 预览。
- 未采用原因：需 `contents: write` 权限、向仓库引入构建产物分支、部署历史不如 OIDC 环境可按次回溯；本项目暂不需要 PR 预览。

## 后果与缓解

- 正面：单流水线、最小权限、本地与 CI 同依赖、仓库无产物分支。
- 负面：首次需在仓库 Settings → Pages → Source 选 GitHub Actions；Material 关键维护至 2027-05-05。缓解：文档写明设置步骤，并跟踪官方 Zensical 迁移路径。

## 状态与替代记录

- 状态：`accepted`
- 替代记录：无
