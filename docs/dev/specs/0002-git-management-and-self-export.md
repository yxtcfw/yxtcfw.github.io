---
title: Spec 0002：Git 管理基础能力与自身导出
type: spec
status: archived
updated: 2026-12-31
---

# Spec 0002：Git 管理基础能力与自身导出

## 背景与目标

骨架 v1 已具备规范编辑文档、读开发文档推进项目与 Git 发布配置，但 Git 仅作为收尾步骤散落在流程中，缺少可执行的状态/漂移诊断工具；同时「复制到新项目」只靠手工修改多处路径与项目名，容易遗漏。本 Spec 将 **Git 管理**确立为 Skill 的一级基础能力，并新增**将自身导出**能力，使 Skill 可一键分发或迁移到任意项目。

## 范围与非目标

**包含**：

- SKILL.md 中将 Git 管理列为一级基础能力（能力三），新增自身导出能力（能力四）。
- `git_manager.py`：只读诊断工作区状态、文档漂移风险、生成 Conventional Commits 提交建议，不擅自写 Git 历史。
- `export_skill.py`：将 Skill 自身导出为独立 Skill 目录或标准分发 zip，支持随项目改名、连带导出文档骨架、`--dry-run` 与防覆盖。
- 配套 references、使用文档、模块文档与导航更新。

**明确排除**：自动执行 `git commit` / `git push` / `git reset` 等写历史操作；生成厂商私有专家包元数据；网络操作。

## 业务规则

- **BR-001**：WHEN 执行任何 Git 写操作或推进任务前 THEN 必须先运行 `git_manager.py status` 或 `git status` 确认工作区状态。
- **BR-002**：WHEN 文档与实现出现漂移风险 THEN 必须给出具体差异文件与建议动作，由用户确认后再修改。
- **BR-003**：`git_manager.py` 只读，禁止调用 `commit`、`push`、`reset`、`rebase`、`checkout` 等改变仓库状态的命令。
- **BR-004**：WHEN 导出 Skill 到目标项目 THEN 必须同步改写目录名、`SKILL.md` 的 `name` 以及目标项目内对旧名的路径引用，且默认不覆盖已存在文件。
- **BR-005**：WHEN 导出为分发包 THEN 包根目录为 `<skill-name>/`，内含 `SKILL.md`、`references/`、`assets/`、`scripts/`，符合 Agent Skills 开放标准的目录约定。
- **BR-006**：导出脚本必须拒绝将自身导出到 Skill 目录内部造成递归复制。

## 验收标准

- **AC-001**：`SKILL.md` 明确包含四项基础能力：规范编辑文档、读开发文档推进项目、Git 管理、将自身导出。
- **AC-002**：`python3 skills/doc-driven-workflow/scripts/git_manager.py status` 输出分支、工作区状态、文档/实现漂移提示与提交建议；支持 `--json`。
- **AC-003**：`python3 skills/doc-driven-workflow/scripts/export_skill.py --archive /tmp/<name>.zip` 生成合法 zip，根为 `<name>/`，含 `SKILL.md` 且改名一致。
- **AC-004**：`export_skill.py --to <target> --name <new-name>` 生成的 Skill 目录中 `SKILL.md` 的 `name` 与目录名一致，无旧名残留。
- **AC-005**：`doc_lint.py` 0 error、`make build` 0 warning/error（本地不产出 `site/`）。

## 接口与数据结构

- `git_manager.py`：`status [--json]`、`drift [--json]`、`suggest [--type TYPE] [--scope SCOPE]`。
- `export_skill.py`：`--to DIR`、`--archive PATH`、`--name NAME`、`--with-scaffold`、`--force`、`--dry-run`、`--root DIR`；无输出参数时默认导出 `dist/<name>.zip`。

## 约束与风险

- 需在非 Git 仓库或空提交仓库中验证 `git_manager.py`，保证无 git 历史时不报错。
- 导出到已有项目时可能覆盖用户自定义模板，故默认拒绝覆盖，仅 `--force` 显式允许。

## 开放问题

无。

---

实现记录：2026-12-31 完成实现与本地校验。
