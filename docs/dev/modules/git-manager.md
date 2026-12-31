---
title: git_manager 状态与漂移诊断
type: module
status: active
updated: 2026-12-31
---

# git_manager 状态与漂移诊断

`skills/doc-driven-workflow/scripts/git_manager.py` 是 Git 管理基础能力的只读诊断入口，把散落的 `git status` / `git log` / `git diff` 检查固化为一条命令，供 AI 与开发者复用。

## 职责

- **status**：输出分支、与上游 ahead/behind、暂存/未暂存/未跟踪文件清单、疑似敏感文件警告、文档漂移风险与 Conventional Commits 提交建议、提交前校验清单。
- **drift**：对比 `docs/` 与各代码目录最后提交日期，标记「代码更新而文档落后」的目录。
- **suggest**：按变更文件推断 `type(scope)` 并给出提交信息建议，支持 `--type` / `--scope` 覆盖。
- 支持 `--root PATH` 与 `--json`；非 Git 仓库安全降级并给出提示。

## 设计约束

1. **只读**：只调用 `git rev-parse`、`status`、`branch`、`log`、`rev-list`，绝不修改工作区或历史（对应 Spec 0002 BR-003）。
2. **零依赖**：仅用 Python 标准库，兼容 Python 3.10+；`status --porcelain=v1 -z` 正确处理含空格与特殊字符的路径。
3. **类型推断**：全 `docs/` 与 `mkdocs.yml` 变更 → `docs`；测试文件 → `test`；CI/构建文件 → `chore`；`skills/` 或 `src/` → `feat`。

## 接口

```bash
python3 skills/doc-driven-workflow/scripts/git_manager.py status
python3 skills/doc-driven-workflow/scripts/git_manager.py status --json
python3 skills/doc-driven-workflow/scripts/git_manager.py drift
python3 skills/doc-driven-workflow/scripts/git_manager.py suggest --type docs --scope usage
```

## 相关文档

- [Spec 0002](../specs/0002-git-management-and-self-export.md)
- Git 工作流规范：`skills/doc-driven-workflow/references/git-workflow.md`
