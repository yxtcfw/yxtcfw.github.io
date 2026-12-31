# Skill 自身导出与接入指南

本 Skill 是「可自举」的：它自带 `scripts/export_skill.py`，能把自身完整导出到任意项目，或打包为符合 Agent Skills 开放标准的分发包，无需手工挑选文件、逐处改路径。

## 一、三种导出模式

| 模式 | 命令 | 产物 |
|---|---|---|
| 打包分发（默认） | `python3 skills/doc-driven-workflow/scripts/export_skill.py` | `dist/doc-driven-workflow.zip`，根为 `<name>/` |
| 指定包路径 | `... --archive /tmp/my-skill.zip` | 指定 zip，含 `SKILL.md`、`references/`、`assets/`、`scripts/` |
| 导出到项目 | `... --to /path/to/project` | `/path/to/project/skills/<name>/` |

常用开关：

- `--name <new-name>`：随目标项目改名，同步替换目录名、`SKILL.md` 的 `name` 字段与 references/scripts 中的旧名路径引用。
- `--with-scaffold`（仅 `--to`）：连带导出 `AGENTS.md`、`README.md`、`Makefile`、`mkdocs.yml`、`requirements-docs.txt`、`.gitignore`、`docs/`、`.github/workflows/docs.yml`。
- `--project-name <显示名>`：配合 `--with-scaffold` 替换骨架中的项目显示名。
- `--dry-run`：只打印计划，不写文件。
- `--force`：允许覆盖已有文件（默认拒绝覆盖并列出冲突）。

## 二、改名规则

`--name` 采用小写字母、数字与连字符（如 `myapp-doc-driven-workflow`）。导出时对所有文本文件做精确字符串替换：

1. 旧 Skill 名 `doc-driven-workflow` → 新名（涵盖 `SKILL.md` frontmatter、`AGENTS.md`、`Makefile` 的 `SKILL_DIR`、`references/` 与 `docs/` 中的脚本路径）。
2. 若指定 `--project-name`，将项目显示名「文档驱动工作流」替换为目标名。

导出后必须满足：`SKILL.md` 的 `name` == 目录名；`Makefile` 的 `SKILL_DIR` 与实际路径一致；无旧名残留。

## 三、接入目标项目步骤

```bash
# 1. 导出 Skill（及可选骨架）
python3 skills/doc-driven-workflow/scripts/export_skill.py \
  --to /path/to/target --name myapp-doc-driven-workflow --with-scaffold \
  --project-name "MyApp"

# 2. 进入目标项目，改写 docs/dev/overview.md 的项目类型、技术栈与构建/测试命令

# 3. 校验与构建
cd /path/to/target
python3 skills/myapp-doc-driven-workflow/scripts/doc_lint.py
make status && make lint && make build   # 本地严格校验，不产出 site/

# 4. 首次提交与推送需用户确认；推送后按 github-pages.md 配置 Pages
```

若目标项目已有 `docs/` 且只想引入 Skill，省略 `--with-scaffold`，随后把 `AGENTS.md` 的核心入口与铁律并入项目现有约定即可。

## 四、分发包结构与校验

标准 zip 结构：

```
<name>/
├── SKILL.md
├── references/
├── assets/templates/
└── scripts/
```

这是 Agent Skills 开放标准（agentskills.io）的目录约定，可被支持该标准的客户端直接发现。分发前建议校验：

```bash
python3 -c "import zipfile; z=zipfile.ZipFile('dist/<name>.zip'); print(z.namelist()[:5])"
python3 skills/doc-driven-workflow/scripts/doc_lint.py
make build
```

## 五、安全边界

- 脚本拒绝导出到源 Skill 目录内部，避免递归复制。
- 默认不覆盖目标已有文件；`--force` 需显式指定。
- 只做本地文件与 zip 写入，不访问网络、不执行 Git 写操作、不修改源项目。
