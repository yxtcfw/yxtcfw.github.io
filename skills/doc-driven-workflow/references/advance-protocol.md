# 文档驱动推进协议

本协议定义「阅读开发文档推进项目」的标准流程，与项目类型（网站、小程序、CLI、库、内容项目、硬件方案等）无关。项目类型与现阶段状态一律从 `docs/dev/` 读取，不凭记忆假设。

## 一、启动：读状态、识别项目类型

按顺序读取，不得跳过：

1. `docs/dev/overview.md` — 项目名称、类型、技术栈、目标用户、边界与非目标、仓库与构建入口。
2. `docs/dev/roadmap.md` — 阶段划分、当前阶段、优先级与完成状态。
3. `docs/dev/modules/index.md` — 已有模块文档清单（系统现状）。
4. `docs/dev/specs/index.md` — 活跃 Spec 清单（待实现意图）。
5. `docs/dev/adr/index.md` — 已接受的架构决策（不可违背的约束）。

也可运行 `python3 skills/doc-driven-workflow/scripts/project_status.py` 一次性获取上述摘要与建议下一步。

## 二、选择下一步任务

按以下优先级判断：

1. 存在 `status: active` 的 Spec → 该 Spec 即当前任务，按其中 AC-xxx 验收标准实施。
2. 无活跃 Spec，但路线图有 `进行中 / 待开始` 且高优先级条目 → 先为该条目写 Spec（`status: draft`），与用户确认意图后改为 `active`。
3. 用户给出新需求 → 先写 Spec 对齐「做什么、不做什么、验收标准」，再进入实现。
4. 仅做文档维护/修复 → 转入「规范编辑文档」流程。

**禁止**：在需求未落到 Spec、验收标准不可验证时直接写实现代码。

## 三、实现阶段（Spec → Dev）

1. **进入计划**：列出将修改的文件、要复用的模块文档、受影响的 ADR 与使用文档。
2. **阅读关联文档**：修改任何模块前，先读 `docs/dev/modules/` 中对应文档；代码与文档冲突时，先确认以哪一方为准，再同步另一方。
3. **按规则实现**：逐条满足 Spec 中的 `BR-xxx` 业务规则与 `AC-xxx` 验收标准；显著架构取舍先写 ADR。
4. **验收自测**：逐条核对 AC-xxx；运行项目自身的构建/测试/校验命令（命令见 `docs/dev/overview.md`）。

## 四、同步阶段（Sync）

实现完成后，按顺序回写文档，缺一不可：

1. 更新 `docs/dev/modules/` 中受影响的模块文档（现状与设计理由）。
2. 将 Spec 状态改为 `archived`，在文末记录实现日期与对应 commit/PR（如有）。
3. 更新 `docs/dev/roadmap.md` 的进度与 `docs/dev/overview.md` 的「当前状态」。
4. 若交付了用户可见的新能力，同步更新 `docs/usage/` 对应文档及 `mkdocs.yml` 导航。
5. 运行一致性校验：
   ```bash
   python3 skills/doc-driven-workflow/scripts/doc_lint.py
   make build    # 本地严格校验，不产出 site/
   ```

## 五、提交与发布

1. `git status` + `git diff --stat` 检查变更范围，确认文档与代码同批次。
2. 按 Conventional Commits 原子提交（详见 `references/git-workflow.md`）。
3. 推送前确认是否发布到 GitHub Pages：推送默认分支即自动触发构建（详见 `references/github-pages.md`）。

## 六、轻量工作流与双态文档

- **小改动**（修 bug、改配置、补文档）：可跳过 Spec，直接「读模块文档 → 实现 → Sync → 原子提交」。
- **文档双态**：Spec 是开发期的草稿与契约，合并时 squash 到最终生效逻辑；Module Doc 与 ADR 是长期资产，持续维护。
- **健康度检查**：定期运行 `project_status.py`，关注「活跃 Spec 长期未归档」「模块文档 updated 远落后于提交」两类漂移信号。
