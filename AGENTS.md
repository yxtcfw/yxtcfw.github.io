# AGENTS.md — 项目协作约定

本项目以 **docs/ 为唯一真源**，采用「文档驱动工作流」Skill（`skills/doc-driven-workflow/`）协作，适用于任何 AI 编码工具（Claude Code、Codex、Cursor、GitHub Copilot、WorkBuddy 等）。

## 项目入口

| 想做什么 | 先读什么 |
|---|---|
| 了解项目是什么 | `docs/index.md`、`docs/dev/overview.md` |
| 使用本项目 / 接入新项目 | `docs/usage/tutorial-getting-started.md` |
| 编写或修改文档 | `skills/doc-driven-workflow/references/doc-spec.md` |
| 依据开发文档推进项目 | `skills/doc-driven-workflow/references/advance-protocol.md` |
| Git 管理、提交与分支 | `skills/doc-driven-workflow/references/git-workflow.md` |
| 构建与发布 | `skills/doc-driven-workflow/references/github-pages.md` |
| 导出 Skill 或接入新项目 | `skills/doc-driven-workflow/references/export-guide.md` |

## 铁律

1. **先读文档再动手**：修改任何模块前先读 `docs/dev/modules/` 对应文档；新增能力前先写 `docs/dev/specs/` Spec 并明确验收标准。
2. **文档先行、原子提交**：同一逻辑变更的文档 + 实现 + 测试在同一 commit 中提交；禁止「先写代码后补文档」。
3. **类型不混写**：使用文档遵循 Diátaxis 四象限；一篇文档只承担一种职能。
4. **不凭记忆推进**：项目类型、技术栈、任务与验收标准以 `docs/` 实际内容为准；缺失时先补文档或询问用户。
5. **先校验后提交**：每次文档变更后运行 `make lint` 与 `make build`，通过后再提交；提交前运行 `make git-status` 检查工作区与漂移。
6. **不擅自写 Git 历史或对外操作**：`git commit`、`git push`、`git reset/rebase`、PR、Pages 设置变更需先经用户确认；`git_manager.py` 仅只读诊断。

## 常用命令

```bash
make status      # 读取 docs/dev/ 输出项目状态与建议下一步
make lint        # 校验 frontmatter、nav 同步与相对链接
make git-status  # 只读诊断 Git 状态、文档漂移与提交建议
make build       # 本地严格构建校验到临时目录，不产出 site/
make serve       # 本地预览文档站
make export      # 将 Skill 自身导出为 dist/<name>.zip
```

## 项目改名与复用

用 `python3 skills/doc-driven-workflow/scripts/export_skill.py --to <目标项目> --name <project>-doc-driven-workflow --with-scaffold` 一键导出并改名；随后同步修改 `docs/index.md`、`docs/dev/overview.md`、`mkdocs.yml` 中的项目名与简介。详见 `docs/usage/howto-export-skill.md`。

## 自动发布

`site/` 是纯 CI 产物，不进 Git、本地不生成。推送到默认分支时，`.github/workflows/docs.yml` 自动执行 `mkdocs build --strict --site-dir site` 并以 OIDC 方式部署到 GitHub Pages。仓库需一次性设置 Settings → Pages → Source = GitHub Actions。
