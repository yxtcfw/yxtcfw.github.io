---
title: ADR-0003：site/ 不进 Git，构建产物只在 GitHub
type: adr
status: active
updated: 2026-12-31
adr_id: "0003"
decision_date: 2026-12-31
decision_status: accepted
---

# ADR-0003：site/ 不进 Git，构建产物只在 GitHub

## 背景

ADR-0002 确定了 GitHub Actions 自动构建并部署 `site/`，但本地 Makefile 的 `make build` 与文档仍默认在项目根生成 `site/`，且预览面板与工作区出现构建产物。需要确立「构建产物只存在于 GitHub」的明确边界，避免本地残留产物被误提交、误导协作或污染工作区。

## 决策

- **`site/` 是纯 CI 产物**：只在 `.github/workflows/docs.yml` 中通过 `mkdocs build --strict --site-dir site` 生成并上传 Pages，从不进入 Git。
- **本地只做严格校验、不落盘**：`make build`（别名 `make check`）执行 `mkdocs build --strict --site-dir <mktemp -d>`，用 `trap` 退出时自动删除临时目录；`make serve` 依赖 MkDocs 内部临时目录，同样不写 `site/`。
- **`.gitignore` 忽略 `site/`** 作为双重保险，防止直接运行裸 `mkdocs build --strict` 时误提交。
- **Skill 与文档统一表述**：`SKILL.md` 铁律新增「产物只在 GitHub」，所有 references、模板说明、教程与命令参考统一改用 `make build` 作为本地校验命令。

## 备选方案

### 方案 A：本地保持生成 `site/`、仅靠 `.gitignore` 隔离

- 优点：本地可直接打开 `site/index.html` 预览。
- 未采用原因：工作区仍有构建产物，易被 `git add -A` 之外的工具或打包流程带入；与「构建产物只在 GitHub」的目标不符。改为 `make serve` 满足本地预览需求。

### 方案 B：本地构建到固定目录 `.build/`

- 优点：路径可预测。
- 未采用原因：仍需清理与忽略规则，且多一个本地约定；`mktemp -d` + `trap` 零残留更干净。

## 后果与缓解

- 正面：工作区与仓库永远没有 `site/`，本地与 CI 用同一份 `requirements-docs.txt` 与 `--strict` 保证校验一致，产物唯一来源是 GitHub Actions。
- 负面：无法直接双击本地 `site/index.html` 预览。缓解：`make serve` 启动本地预览服务器，CI 构建结果在 GitHub Pages 可访问。

## 状态与替代记录

- 状态：`accepted`
- 替代记录：细化 [ADR-0002](0002-mkdocs-material-pages-oidc.md) 中 `site/` 的产出位置，原 ADR 其余决策不变。
