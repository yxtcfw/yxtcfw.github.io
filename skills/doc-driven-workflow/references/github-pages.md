# MkDocs 构建与 GitHub Pages 自动发布

## 一、本地校验（不产出 `site/`）

**`site/` 是纯 CI 产物，本地不生成、不提交到 Git。** 本地只做严格构建校验，输出到系统临时目录并自动清理：

```bash
python3 -m pip install -r requirements-docs.txt
make check                     # 或 make build：mkdocs build --strict --site-dir <临时目录>，用完即删
make lint                      # 文档规范校验
make serve                     # 本地预览 http://127.0.0.1:8000（MkDocs 内部使用临时目录，不写 site/）
```

直接运行裸 `mkdocs build --strict` 会在项目根产出 `site/`；如需这样做请构建到临时目录：`mkdocs build --strict --site-dir "$(mktemp -d)"`。

`mkdocs.yml` 关键项：`docs_dir: docs`、`site_dir: site`（仅供 CI 使用）、`theme.name: material`、`plugins: [search]`。`.gitignore` 仍忽略 `site/` 作为双重保险。

依赖版本由 `requirements-docs.txt` 固定，本地与 CI 使用同一份文件，保证构建一致。

## 二、GitHub Pages 自动发布（OIDC 官方 Actions 方案）

`.github/workflows/docs.yml` 在推送到默认分支或手动触发时执行：

1. `actions/checkout@v4` 拉取源码
2. `actions/setup-python@v5` 安装 Python 3.12
3. `pip install -r requirements-docs.txt`
4. `mkdocs build --strict --site-dir site`（唯一产出 `site/` 的环节）
5. `actions/upload-pages-artifact@v3` 上传 `site/`
6. `actions/deploy-pages@v4` 发布到 GitHub Pages

**权限**：仅需 `pages: write` 与 `id-token: write`（OIDC），无需 `contents: write`，不创建 `gh-pages` 分支。

**一次性仓库设置（必须）**：
仓库 → Settings → Pages → Build and deployment → Source 选择 **GitHub Actions**（不要选 "Deploy from a branch"）。未设置时首次部署会被 Pages 拒绝。

**访问地址**：`https://<username>.github.io/<repo>/`；组织或自定义域名按 GitHub Pages 规则配置。

## 三、常见问题排查

| 现象 | 原因 | 处理 |
|---|---|---|
| 首次部署报 Pages 权限错误 | Source 未设为 GitHub Actions | 按上方一次性设置 |
| 构建报 warning 后中止 | `--strict` 遇到失效链接或未登记页面 | 运行 `doc_lint.py` 与 `make build` 本地复现并修复 |
| 页面中文搜索异常 | 搜索插件语言配置 | Material 的 search 已内置中文分词支持，确认未覆盖 `search` 插件配置 |
| 首页样式丢失 | `site_url` 与仓库名不匹配 | 项目页设置 `site_url: https://<user>.github.io/<repo>/` |
| 构建成功但内容未更新 | 缓存或分支不对 | 检查推送分支是否为 workflow 监听分支；`gh run view --log` 看产物路径 |

## 四、对比其他方案（背景）

- `mkdocs gh-deploy --force`：把构建产物推到 `gh-pages` 分支，最简单但需 `contents: write`，仓库多一个产物分支，且部署历史不易回溯。
- `peaceiris/actions-gh-pages`：适合需要 PR 预览的场景，同样依赖 `gh-pages` 分支。
- 本方案采用 GitHub 官方 OIDC 流水线：单条流水线、最小权限、可按次回滚、仓库干净。

## 五、主题生命周期提醒

Material for MkDocs 关键维护持续至 **2027-05-05**，其官方继任者为同团队的 **Zensical**（兼容现有 Material 配置与内容）。届时可平滑迁移，无需重写 `docs/` 内容。
