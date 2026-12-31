# Doc-Driven Workflow

一个**以文档为唯一真源**的通用项目骨架：AI 助手按规范编辑使用文档与开发文档，通过阅读开发文档推进任意类型项目，以 Git 管理保持文档与代码自洽，并可将 Skill 自身导出到任意项目随名复用；推送到 GitHub 后由 GitHub Actions 自动构建 MkDocs 文档站并发布到 GitHub Pages。

能力以 **Agent Skills 开放标准**（`skills/doc-driven-workflow/SKILL.md`）交付，配合跨工具约定文件 `AGENTS.md`，不绑定特定 AI 客户端，随仓库版本化、随项目改名。

## 目录

```
skills/doc-driven-workflow/   # 通用能力内核（SKILL.md + references + templates + scripts）
AGENTS.md                     # 跨工具项目入口
docs/                         # 文档真源：usage（使用文档）+ dev（开发文档）
mkdocs.yml                    # MkDocs 配置：docs → site
requirements-docs.txt         # 本地与 CI 共用的固定版本依赖
.github/workflows/docs.yml    # push → mkdocs build --strict --site-dir site → GitHub Pages (OIDC)
site/                         # 仅 GitHub Actions 构建产物（不进 Git，本地不生成）
dist/                         # Skill 导出分发包（.gitignore 忽略）
Makefile                      # status / lint / git-status / build / serve / export
```

## 快速开始

```bash
python3 -m pip install -r requirements-docs.txt
make status
make lint
make git-status     # 检查 Git 状态、文档漂移与提交建议
make build          # 本地严格校验到临时目录，不产出 site/
make serve          # 本地预览 http://127.0.0.1:8000
make export         # 导出 Skill 自身为 dist/doc-driven-workflow.zip
```

详细步骤见 [使用文档](docs/usage/tutorial-getting-started.md)、[开发文档](docs/dev/overview.md)。

## 四项基础能力

1. **规范编辑文档**：Diátaxis 四象限组织使用文档；Spec / Module Doc / ADR 组织开发文档。
2. **读文档推进项目**：读 `docs/dev/overview.md` 识别项目类型与状态，按活跃 Spec 的验收标准实现并同步回写。
3. **Git 管理**：`git_manager.py` 只读诊断工作区与文档漂移、生成提交建议；文档与代码原子提交，遵循 Conventional Commits；写历史须经用户确认。
4. **将自身导出**：`export_skill.py` 一键导出标准 Skill 目录或 zip，支持随项目改名与骨架连带导出，见 [如何导出 Skill](docs/usage/howto-export-skill.md)。

## 文档驱动闭环

1. **写文档**：用 Diátaxis 四象限组织使用文档；用 Spec / Module Doc / ADR 组织开发文档。
2. **读文档推进**：读 `docs/dev/overview.md` 识别项目类型与状态，按活跃 Spec 的验收标准实现。
3. **同步回写**：更新模块文档、归档 Spec、更新路线图与必要的使用文档。
4. **原子提交**：`make git-status` 检查后，文档与代码同一次 commit，遵循 Conventional Commits。
5. **自动发布**：push 默认分支 → GitHub Actions 执行 `mkdocs build --strict --site-dir site` 构建 `site/` → 部署 GitHub Pages（`site/` 只在 GitHub 生成，不进 Git）。

## 接入 GitHub Pages

1. 在 GitHub 创建仓库并推送本项目（首次需用户确认）。
2. 仓库 Settings → Pages → Build and deployment → Source 选择 **GitHub Actions**。
3. 之后每次推送默认分支即自动更新站点，地址 `https://<username>.github.io/<repo>/`。

## 许可

MIT
