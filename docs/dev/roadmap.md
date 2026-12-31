---
title: 开发路线图
type: roadmap
status: active
updated: 2026-12-31
---

# 开发路线图

## 阶段一：骨架与文档规范（已完成）

- [x] 建立 Agent Skills 内核（SKILL.md + 四份 references + 七份模板）
- [x] 建立 docs/ 使用文档（Diátaxis 四象限）与开发文档（概览/路线图/规范/协议/Spec/Module/ADR）
- [x] 实现 `doc_lint.py` 与 `project_status.py`
- [x] 配置 MkDocs Material 与 `mkdocs.yml`
- [x] 配置 GitHub Actions OIDC 自动发布工作流
- [x] 本地严格构建校验（不产出 `site/`）；`site/` 仅在 GitHub Actions 构建
- [x] Spec 0002：将 Git 管理确立为一级基础能力，新增 `git_manager.py`
- [x] Spec 0002：实现 Skill 自身导出 `export_skill.py` 与导出指南
- [x] ADR-0003：`site/` 不进 Git，本地严格校验到临时目录、构建产物只在 GitHub Actions

## 阶段二：实际项目接入（待开始）

- [ ] 使用 `export_skill.py --to ... --with-scaffold` 在真实项目中接入并替换项目名、简介与导航
- [ ] 按项目类型补齐 `docs/dev/overview.md` 的技术栈与构建/测试命令
- [ ] 为首个功能需求创建 Spec 并按推进协议实现
- [ ] 推送到 GitHub 并完成 Pages → GitHub Actions 设置，验证在线站点

## 阶段三：能力增强（备选）

- [ ] 增加 `doc_lint.py` 的 Mermaid 图与代码片段校验
- [ ] 增加变更日志（CHANGELOG）与版本发布脚本
- [ ] 跟踪 Material for MkDocs → Zensical 迁移路径（2027-05-05 前）
