---
title: 如何导出 Skill 并接入新项目
type: howto
status: active
updated: 2026-12-31
---

# 如何导出 Skill 并接入新项目

本 Skill 可把自身导出为独立目录或标准分发包，随目标项目改名复用，无需手工挑选文件或逐处修改路径。

## 步骤 1：选择导出方式

```bash
# 打包为标准 Skill 分发包（默认输出到 dist/doc-driven-workflow.zip）
python3 skills/doc-driven-workflow/scripts/export_skill.py

# 导出到已有项目（只放 Skill，不动其 docs/ 与配置）
python3 skills/doc-driven-workflow/scripts/export_skill.py \
  --to /path/to/target --name myapp-doc-driven-workflow

# 导出到新项目并连带完整骨架
python3 skills/doc-driven-workflow/scripts/export_skill.py \
  --to /path/to/target --name myapp-doc-driven-workflow \
  --with-scaffold --project-name "MyApp"
```

先用 `--dry-run` 预览文件清单；若目标文件已存在，默认拒绝覆盖，确认无误后加 `--force`。

## 步骤 2：核对改名一致性

导出后检查以下三项：

- 目录名为 `<new-name>`；
- `SKILL.md` frontmatter 的 `name` 与目录名一致；
- `AGENTS.md` 与 `Makefile` 的 `SKILL_DIR` 指向新路径，无旧名残留。

## 步骤 3：接入目标项目并校验

```bash
cd /path/to/target
# 编辑 docs/dev/overview.md，写明项目类型、技术栈与构建/测试命令
python3 skills/myapp-doc-driven-workflow/scripts/doc_lint.py
make status && make lint && make build
```

## 步骤 4：提交与发布

文档与实现同一次原子提交，遵循 [Git 工作流](../dev/development-protocol.md) 与 Skill 内的 `references/git-workflow.md`。提交与推送须经用户确认；推送默认分支后 GitHub Actions 自动构建站点。

!!! note "更多选项"
    全部参数、zip 结构与安全边界见 Skill 内的 `references/export-guide.md`。
