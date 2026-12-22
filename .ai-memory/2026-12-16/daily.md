## [20:33] - Bug 修复: 修复代码块复制按钮在移动端被撑满整行的问题

- **文件**: `src/styles/site.css`
- **决策**: 不改全局 `button { width: 100% }`，只用更高优先级的 `.code-copy` 做局部覆盖；按钮加 `flex: 0 0 auto`、`width: auto`、`min-width: 72px`，移动端 `min-height: 44px`；语言标签加 `min-width: 0` 与 ellipsis，避免窄屏挤压。
- **验证**: 修复前 3 项源码断言 FAIL；修复后 8 项源码断言 PASS。`npm run build` 成功（21 页，static copied=10）；编译 CSS `dist/_astro/_slug_.DwFTKe5B.css` 9 项断言 PASS，移动端覆盖规则位于全局 `button{width:100%}` 之后；`git diff --check` PASS。生成 `outputs/code-copy-mobile-probe-20261216.html` 与 `outputs/code-copy-mobile-fix-acceptance-20261216.md`。未提交、未推送。
