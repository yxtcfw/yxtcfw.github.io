---
title: export_skill 自身导出
type: module
status: active
updated: 2026-12-31
---

# export_skill 自身导出

`skills/doc-driven-workflow/scripts/export_skill.py` 实现 Skill 的「将自身导出」基础能力：把 Skill 完整复制到目标项目或打包为符合 Agent Skills 开放标准的分发包，并随项目改名。

## 职责

- **发现源 Skill**：默认从 `<root>/skills/doc-driven-workflow/` 读取，找不到时自动发现 `<root>/skills/` 下含 `SKILL.md` 的目录。
- **导出模式**：`--to TARGET` 写入 `TARGET/skills/<name>/`；`--archive PATH` 或默认无参数写 `dist/<name>.zip`（zip 根目录为 `<name>/`）。
- **改名与骨架**：`--name` 同步替换目录名、`SKILL.md` 的 `name` 与所有文本中的旧名路径引用；`--with-scaffold`（配合 `--to`）连带导出 `AGENTS.md`、`docs/`、配置与 workflow，`--project-name` 替换显示名。
- **安全**：`--dry-run` 预览、`--force` 才允许覆盖、拒绝导出到源 Skill 目录内部造成递归；不访问网络、不写 Git 历史。

## 设计约束

1. **单一真源**：导出的是 Skill 自身目录，不另维护一份待分发副本，避免方法论分叉（对应 Spec 0002 BR-005）。
2. **零依赖**：仅用 Python 标准库（`pathlib`、`zipfile`、`argparse`、`re`），兼容 Python 3.10+。
3. **改动最小**：只替换精确旧名字符串，跳过 `__pycache__`、`.pyc`、`.DS_Store`，不触碰二进制文件。

## 接口

```bash
python3 skills/doc-driven-workflow/scripts/export_skill.py --dry-run
python3 skills/doc-driven-workflow/scripts/export_skill.py --archive /tmp/skill.zip --name my-skill
python3 skills/doc-driven-workflow/scripts/export_skill.py --to /path/to/proj --name my-skill --with-scaffold
```

## 相关文档

- [Spec 0002](../specs/0002-git-management-and-self-export.md)
- 操作指南：`docs/usage/howto-export-skill.md`
- 完整规范：`skills/doc-driven-workflow/references/export-guide.md`
