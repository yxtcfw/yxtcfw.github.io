---
name: doc-driven-workflow
description: "文档驱动的项目协作工作流：按规范编写与管理使用文档/开发文档，阅读 docs/ 中的开发文档识别项目类型并推进任意类型项目（网站、小程序、CLI、库、内容项目等），遵循 Diátaxis 四象限与文档驱动开发（Spec/Doc/ADR）规范；以 Git 管理为基础能力（状态与漂移诊断、原子提交、分支/PR、推送发布）；并能将自身导出为独立 Skill 目录或标准分发包，随项目改名复用。Use when: (1) 编写、修改、审查、整理 docs/ 下的使用文档或开发文档；(2) 需要根据开发文档继续推进项目、判断下一步任务或同步文档与实现；(3) 需要检查 Git 状态、排查文档漂移、按规范提交或配置 GitHub Pages 自动发布；(4) 需要把本 Skill 导出到其它项目、打包分发或随项目改名；(5) 需要校验文档规范、检查失效链接、更新 mkdocs 导航或做本地严格构建校验。"
license: MIT
compatibility: "Requires Python 3.10+ for bundled scripts; MkDocs 1.6+ with Material theme for site builds. Works with any AI coding agent supporting the Agent Skills open standard."
metadata:
  author: WorkBuddy
  version: "1.1.0"
  standard: "Agent Skills (agentskills.io)"
agent_created: true
---

# 文档驱动工作流

本 Skill 让 **docs/ 成为项目唯一真源**：一面协助编写规范的使用文档与开发文档，一面通过阅读开发文档推进任意类型项目落地，并以 Git 管理保证文档、实现、历史与在线文档站始终自洽，必要时可将自身导出复用。

## 四项基础能力

1. **规范编辑与管理文档** — 判类型、套模板、同步导航、校验构建。
2. **阅读开发文档推进项目** — 读状态、选任务、按 Spec 实现、同步回写，项目类型无关。
3. **Git 管理** — 诊断状态与文档漂移、原子提交、分支/PR、触发发布；只读诊断，写历史需用户确认。
4. **将自身导出** — 导出为独立 Skill 目录或标准分发 zip，随目标项目改名，连带导出文档骨架。

## 核心原则（铁律）

1. **文档先行**：显著变更先写 Spec（`docs/dev/specs/`），再实现，再同步模块文档。禁止先写代码后补文档。
2. **原子提交**：同一逻辑变更的文档 + 实现 + 测试在同一 Git commit 中提交，保证仓库在任一 commit 上文档与代码自洽。
3. **类型不混写**：使用文档遵循 Diátaxis 四象限（教程 / 操作指南 / 参考 / 解释），一篇文档只承担一种职能。
4. **不凭记忆推进**：项目类型、技术栈、当前任务、验收标准一律以 `docs/` 中的实际内容为准；文档缺失时先补文档或向用户确认，不臆造。
5. **先校验后提交**：每次文档变更后执行 `doc_lint.py` 与本地严格构建校验（`make build`），通过后再提交。
6. **产物只在 GitHub**：`site/` 仅由 GitHub Actions 从 `docs/` 构建并部署，本地不生成、不提交到 Git。
7. **不擅自写 Git 历史**：`git commit`、`git push`、`git reset/rebase`、强推、改历史均需先经用户确认。

## 能力一：规范编辑与管理文档

1. **定位文档类型**：阅读 [references/doc-spec.md](references/doc-spec.md)，判定属于 Diátaxis 哪一象限，或属于开发文档中的 Spec / Module Doc / ADR / 路线图。
2. **套用模板**：从 `assets/templates/` 选取对应模板，保留 frontmatter 与固定章节骨架；模板清单见 `assets/templates/README.md`。
3. **遵循写作规则**：frontmatter 必填 `title`、`type`、`status`、`updated`；使用相对链接引用其他文档；新增页面必须同步登记到 `mkdocs.yml` 的 `nav`。
4. **维护状态流转**：`draft → active → deprecated → archived`；已接受的 ADR 不改写，变更以新 ADR 取代。
5. **校验**（本地严格校验到临时目录，不产出 `site/`）：
   ```bash
   python3 skills/doc-driven-workflow/scripts/doc_lint.py
   make build    # 等价于 mkdocs build --strict --site-dir <临时目录>，用完即删
   ```

## 能力二：阅读开发文档推进项目

用于「继续做」「按文档推进」「下一步做什么」等请求，与项目具体技术栈无关：

1. **读状态**：运行 `python3 skills/doc-driven-workflow/scripts/project_status.py` 获取文档与任务概览，再阅读 `docs/dev/overview.md` 与 `docs/dev/roadmap.md`，识别项目类型、技术栈、阶段与约束。
2. **定任务**：按 [references/advance-protocol.md](references/advance-protocol.md) 选择优先级最高且未完成的 Spec 或任务；若需求不清楚，先补 Spec 并与用户对齐，不直接猜测实现。
3. **按文档实现**：依照 Spec 的验收标准（AC-xxx）与 Module Doc 的现有设计实施；遇到架构取舍时先写 ADR。
4. **同步回写**：更新 `docs/dev/modules/` 对应模块文档、Spec 状态、路线图进度、必要的使用文档；执行 `doc_lint.py` 与 `make build`（本地严格校验）。
5. **Git 收尾**：按能力三做状态检查与原子提交；需要发布时推送触发自动构建。

## 能力三：Git 管理（基础能力）

完整规范见 [references/git-workflow.md](references/git-workflow.md)，按五步闭环执行：

1. **看清现状**：任何任务前与提交前运行 `python3 skills/doc-driven-workflow/scripts/git_manager.py status`（支持 `--json`），查看分支、上下游差异、暂存/未暂存/未跟踪文件、敏感文件警告与文档漂移风险。
2. **定位漂移**：出现文档与实现脱节时运行 `git_manager.py drift`，对比 `docs/` 与各代码目录最后提交日期，再用 `git log`/`git diff` 提取行为变化，补写模块文档与使用文档。
3. **原子提交**：运行 `git_manager.py suggest` 生成 Conventional Commits 建议；确认 `doc_lint.py`、`make build`（本地严格校验）与项目测试通过后，**经用户确认**才执行 `git add` / `git commit`，文档与实现同一次提交。
4. **分支与 PR**：从默认分支切 `feat/<short-name>`，一分支一 Spec；经用户确认后推送并建 PR，描述写明关联 Spec/ADR、验收核对与校验结果。
5. **发布**：经用户确认后 push 默认分支，GitHub Actions 以 OIDC 方式构建 `site/` 并部署 GitHub Pages；`site/` 只在 CI 生成、不进 Git。配置与排错见 [references/github-pages.md](references/github-pages.md)。

`git_manager.py` 全程只读，不执行任何写 Git 历史的操作；在非 Git 仓库也能安全运行。

## 能力四：将自身导出

把本 Skill 复制到其它项目或打包分发，详见 [references/export-guide.md](references/export-guide.md)：

```bash
# 一键导出为标准 Skill 分发包 dist/<name>.zip（默认行为）
python3 skills/doc-driven-workflow/scripts/export_skill.py

# 导出到目标项目并随项目改名（目录名与 SKILL.md 的 name 同步）
python3 skills/doc-driven-workflow/scripts/export_skill.py --to /path/to/project --name myproj-doc-driven-workflow

# 连带导出 AGENTS.md、docs/ 骨架、mkdocs.yml、workflow 与 Makefile
python3 skills/doc-driven-workflow/scripts/export_skill.py --to /path/to/project --name myproj-doc-driven-workflow --with-scaffold

# 打包为指定 zip；--dry-run 预览，--force 允许覆盖
python3 skills/doc-driven-workflow/scripts/export_skill.py --archive /tmp/skill.zip --dry-run
```

导出后目标项目即具备本 Skill 的全部 references、模板与脚本；改名时同步改写旧名引用，默认不覆盖已有文件，且拒绝导出到自身目录造成递归。

## References

| 文件 | 何时阅读 |
|---|---|
| [references/doc-spec.md](references/doc-spec.md) | 编写、修改、审查任何文档前 |
| [references/advance-protocol.md](references/advance-protocol.md) | 依据开发文档推进项目、写 Spec、做同步时 |
| [references/git-workflow.md](references/git-workflow.md) | 检查 Git 状态、提交、分支、PR、排查文档漂移时 |
| [references/github-pages.md](references/github-pages.md) | 配置或排查 MkDocs 自动构建与发布时 |
| [references/export-guide.md](references/export-guide.md) | 导出 Skill、接入新项目或随项目改名时 |

## Scripts

| 脚本 | 用途 |
|---|---|
| `scripts/doc_lint.py` | 校验 frontmatter、nav 同步、相对链接、文档类型与状态 |
| `scripts/project_status.py` | 输出 Spec/模块/ADR/路线图状态摘要与建议下一步 |
| `scripts/git_manager.py` | 只读诊断 Git 状态与文档漂移、生成提交建议（`status`/`drift`/`suggest`） |
| `scripts/export_skill.py` | 将 Skill 自身导出为目标目录或标准分发 zip，支持改名与骨架导出 |
