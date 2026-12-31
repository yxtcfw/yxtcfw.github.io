# 文档模板清单

新增文档时复制对应模板到 `docs/` 目标位置，替换尖括号占位符，并按 `references/doc-spec.md` 更新 `mkdocs.yml` 的 `nav`。

| 模板 | 目标目录 | 适用 |
|---|---|---|
| `tutorial.md` | `docs/usage/` | 教程：带读者完成一次完整实践 |
| `howto.md` | `docs/usage/` | 操作指南：完成某个具体目标 |
| `reference.md` | `docs/usage/` | 参考：穷举配置/接口/命令 |
| `explanation.md` | `docs/usage/` | 解释：讲清背景与为什么 |
| `spec.md` | `docs/dev/specs/` | 开发前规格：定义做什么、不做什么、验收标准 |
| `module.md` | `docs/dev/modules/` | 模块文档：系统现状与设计理由 |
| `adr.md` | `docs/dev/adr/` | 架构决策记录：编号递增、已接受不改写 |
