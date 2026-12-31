# Git 工作流规范

本文档定义项目必备的 Git 知识、提交规范与文档漂移排查方法，适用于任意项目类型。执行任何写操作前先 `git status` 确认工作区状态。

## 〇、Git 管理基础能力（操作清单）

Git 管理是本 Skill 的一级基础能力，覆盖「看清现状 → 定位漂移 → 原子提交 → 分支协作 → 触发发布」五步。除发布推送外，**全程只读诊断，写历史须经用户确认**。

| 场景 | 动作 |
|---|---|
| 开始任何任务前 | `python3 skills/doc-driven-workflow/scripts/git_manager.py status` 检查分支、工作区、敏感文件与漂移风险 |
| 排查文档与实现脱节 | `git_manager.py drift` 对比 `docs/` 与各代码目录最后提交日期，再按第二节定位差异 |
| 准备提交 | `git_manager.py suggest` 生成 Conventional Commits 建议；核对 checklist 后由用户确认再 `git add` / `git commit` |
| 多人协作与 PR | 按第五节切分支、推分支、建 PR；`gh run list` 看构建状态 |
| 发布文档站 | 用户确认后 push 默认分支，触发第六节与 `github-pages.md` 的自动构建 |

`git_manager.py` 支持 `--json`（便于工具读取）、`--root PATH`；它**只调用只读 git 子命令**，绝不执行 `commit`、`push`、`reset`、`rebase`、`checkout`。在非 Git 仓库、空提交仓库中也能安全运行。

## 一、常用诊断命令

| 目的 | 命令 |
|---|---|
| 工作区状态 | `git status --short` |
| 变更概览 | `git diff --stat` |
| 指定文件差异 | `git diff -- docs/` |
| 近期提交 | `git log --oneline -20` |
| 某文档历史 | `git log --oneline -- docs/dev/overview.md` |
| 定位最近改动提交 | `git log -1 --format='%h %ad %s' --date=short -- <path>` |
| 某人某段时间的提交 | `git log --author=<name> --since="2 weeks ago" --oneline` |
| 查某行是谁改的 | `git blame -L 10,20 <file>` |

## 二、文档漂移排查

文档与实现脱节时，按此顺序定位：

1. `git log --oneline -10 -- docs/` 与 `git log --oneline -10 -- <实现目录>` 对比最近修改时间。
2. 若实现更新而文档未更新：`git diff <旧commit> HEAD -- <实现目录>` 提取行为变化，对照 `docs/dev/modules/` 与 `docs/usage/` 补写。
3. 检查 `docs/` 中 frontmatter 的 `updated` 是否落后于对应模块最后提交日期。
4. 修复后重新运行 `doc_lint.py` 与 `make build`（本地严格校验）。

## 三、提交规范（Conventional Commits）

格式：`<type>(<scope>): <subject>`，subject 用中文或英文祈使句，不超过 72 字符。

| type | 适用场景 |
|---|---|
| `docs` | 仅文档变更（新增/修改/归档文档、更新导航） |
| `feat` | 新增用户可见能力（须同步使用文档） |
| `fix` | 修复缺陷（须同步模块文档或 ADR） |
| `refactor` | 重构，不改变外部行为 |
| `chore` | 构建、CI、依赖、脚本等维护性变更 |
| `test` | 测试相关 |

常用 scope：`docs`、`usage`、`dev`、`specs`、`modules`、`adr`、`ci`、`mkdocs`。

## 四、原子提交铁律

- 同一逻辑变更的 **Spec/文档 + 实现 + 测试 + 使用文档更新** 放进同一个 commit，或同一个原子 PR。
- 禁止「先提交裸代码、以后补文档」或「只改代码不改对应 Spec/模块文档」。
- commit 前必跑校验：`doc_lint.py`、`make build`、项目自身测试。

## 五、分支与协作

1. 从默认分支（`main` 或 `master`）切出特性分支：`git checkout -b feat/<short-name>`。
2. 一次分支聚焦一个 Spec 或一个明确目标，避免混杂无关改动。
3. 推送分支并创建 PR：`git push -u origin feat/<short-name>`，可用 `gh pr create --fill` 或 `gh pr create --title "..." --body "..."`。
4. PR 描述写明：关联 Spec/ADR、验收标准核对结果、文档变更清单、校验命令结果。
5. 合并后清理本地分支：`git branch -d feat/<short-name>`。

## 六、边界与安全

- **不得擅自执行**：`git push`、`git commit`、`git reset --hard`、`git rebase`、强推、修改历史、删除分支——需先向用户确认。
- 不提交密钥、令牌、`.env`、凭据文件；`.gitignore` 应排除 `site/`、`__pycache__/`、`.env` 等。
- `site/` 是纯 CI 构建产物，仅由 GitHub Actions 从 `docs/` 生成并部署；本地不生成 `site/`，`.gitignore` 忽略 `site/` 作为双重保险。
- 使用 `gh` CLI 查看流水线：`gh run list`、`gh run view --log`、`gh api repos/<owner>/<repo>/pages`。
