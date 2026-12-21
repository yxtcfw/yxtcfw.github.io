# kb-project

当前定位：**干净的 Astro 站点构建器**。项目构建为一个统一站点；`content/` 是唯一内容真源。所有带 `site.config.json` 的站点都会被发现并纳入发布矩阵：根站 `content/site.config.json` 与每个 `content/<id>/site.config.json`。构建阶段只做 Markdown 渲染与非 md 静态资源复制；发布阶段根站直接发布 `dist/`，子站按文件夹原地分发后发布。

项目不保留数据层、插件层、采集逻辑、检索索引或其他内容生产功能。

源码真源为 `yxtcfw/yxtcfw.github.io@main`。所有静态产物统一发布到各自配置仓库的 `gh-pages` 分支：根站发布 `yxtcfw/yxtcfw.github.io@gh-pages`，子站按配置发布到对应仓库的 `gh-pages`。源码分支 `main` 与产物分支 `gh-pages` 分离。

## 运行环境

- Node `>=22.23.4`；本地与 GitHub Actions 固定使用 `22.24.0`。
- Astro `7.5.2`：Astro 7 默认改用 Sätteri Markdown 处理器，本项目通过 `@astrojs/markdown-remark` 的 `unified()` 保留现有 remark/rehype 插件链。
- Tailwind CSS `4.3.5` 与 `@tailwindcss/vite` `4.3.5`，兼容 Astro 7 内置的 Vite 8。

## 目录与真源

- `content/index.md`：根站首页，构建为 `dist/index.html`。
- `src/pages/404.astro`：GitHub Pages 自定义 404 页，构建为 `dist/404.html`；子站分发时注入 `dist/<id>/404.html` 并重写站内链接。该页不索引、不输出 canonical。
- `content/site.config.json`：根站配置真源（名称、URL、仓库、分支、域名、菜单、页脚），发布产物为 `dist/`。
- `content/CNAME`：根站域名真源，构建时原样复制到 `dist/CNAME`。
- `content/<id>/site.config.json`：子站配置真源（名称、菜单、域名、目标仓库、分支、页脚），发布产物为 `dist/<id>/`。
- `content/<id>/**/*.md`：分发单元内容，按目录层级输出为 HTML；`index.md` 是目录首页。
- `content/<id>/` 下非 md 文件：原样复制到 `dist/<id>/`，例如 `h5/`、CNAME、图片。
- `src/` 与 `scripts/`：只负责路由、渲染、构建和分发，不承载内容真源。

## 本地 dev 与预览

```bash
npm run dev
```

默认监听 `127.0.0.1:4321`，`content/` 下所有内容都在同一个站点中：

- `http://127.0.0.1:4321/`：统一站点首页，来自 `content/index.md`。
- `http://127.0.0.1:4321/hk/`：hk 分发单元首页，来自 `content/hk/index.md`。
- `http://127.0.0.1:4321/hk/h5/flowcard.html`：静态 H5，不参与 Markdown 构建。
- `http://127.0.0.1:4321/404`：自定义 404 页预览，构建后为 `dist/404.html`。
- `content/` 下其他可发布静态文件（如 `CNAME`、图片、JSON）也按同名路径直出；`.md`、`site.config.json`、隐藏/下划线文件与构建保留路径不直出。
- 也可指定 `--host` / `--port`；热更新由 Astro/Vite 原生 HMR 提供。

## 构建与分发

```bash
node scripts/discover-sites.mjs  # 发现所有带 site.config.json 的站点
npm run build                    # content/ 单次构建为 dist/
npm run distribute -- hk         # 子站原地分发：dist/hk/ 改造为可发布单元
bash scripts/publish-site.sh hk yxtcfw/hk gh-pages
```

- `scripts/discover-sites.mjs`：扫描 `content/site.config.json` 与 `content/*/site.config.json`，输出发布矩阵；每项含 `outDir`、`distribute`、`publishMode`。根站 `distribute=false`（直接发布 `dist/`），子站 `distribute=true`（发布 `dist/<id>/`）。
- `scripts/build-all.mjs`：执行一次 Astro 构建，再复制 `content/` 下的非 md 静态资源；Astro 7 的 CLI 入口为 `node_modules/astro/bin/astro.mjs`；`404.html` 与 `index.html` 等同属生成产物保留路径，禁止静态资源占用。
- `scripts/distribute-site.mjs <id>`：只对 `distribute=true` 的子站使用。**原地**改造 `dist/<id>/`：注入共享静态资源（`_astro/` 与根文件），把 `/<id>/` 前缀重写为仓库根路径，生成该分发单元的 sitemap / robots，并校验无 H5 入索引。不产生 `publish/` 中间目录；重新 `npm run build` 即恢复统一站点。
- `scripts/publish-site.sh <id> <owner/repo> <branch>`：把原地分发后的子站 `dist/<id>/` 以覆盖式发布到目标仓库分支。Token 来自 `GIT_REMOTE_TOKEN` / `SITE_PAT`，无 Token 时使用本地 SSH。
- `.github/workflows/publish-sites.yml`：push main 后发现所有站点 → 构建一次 → 根站用同仓 `GITHUB_TOKEN` 覆盖发布 `dist/` 到 `gh-pages`，子站矩阵原地分发后用 `SITE_PAT` 覆盖发布 `dist/<id>/` 到 `gh-pages`。
- `.github/workflows/validate.yml`：PR / push 时构建一次；根站校验统一产物与 `CNAME`，子站校验原地分发产物；不推送。

构建不联网、不生成内容真源、不回写 `content/`。

## 列表插槽

Markdown 中的列表插槽在构建期替换为静态对话气泡，零客户端脚本：

- `{% pages /%}`：当前目录下的非 `index.md` 条目页，不遍历子目录。
- `{% lists /%}`：当前目录的直接下级目录 `index.md`，不递归更深层级。

标题层级：本页正文的 H1（缺失时取 frontmatter `title`）以及所有 H2/H3 都渲染成右侧用户气泡；对应正文渲染成左侧助手气泡。列表插槽插入的每条内容也按同一语义拆分：标题是右侧用户气泡，简介是左侧助手气泡，末尾以「查看原文」链接跳转，不再使用整卡覆盖链接或背景图卡。H1 不再是 hero 卡，标题不再嵌在正文卡片里，H2/H3 均可以有 0/1/多个。

整页对话流（`kb-conversation`）：正文在前，开场助手气泡与底部固定输入栏在后，消息流不再套独立外壳边框，气泡自身保留 HUD 网格底/荧光描边/角标。`kb-page-frame` 是一整圈收窄到内容列窗口（居中，宽 `min(880px, 100% - 2×inset)`）的 fixed 终端边框（右上 + 左下 L 角标、荧光描边、网格底），把 HUD 顶栏、消息流、底部输入栏三者一起包进同一个科幻窗口——顶栏与输入栏同宽居中并贴合上下框边，`--kb-frame-inset` 桌面 8px / 移动 6px，边框 `pointer-events:none` 只做描边不拦交互。打开页面默认滚到最新一条；点击开场气泡「本页导览」的 H2 锚点会平滑滚回上方对应标题用户气泡；搜索提问后用户气泡 + 助手结果气泡追加到页面末尾并自动滚到最新。顶栏替换为截图同款 HUD 系统提示条（`SYSTEM // PROMPT` + 时间戳 + ✦ 助手身份 + 存图），原导航菜单与页脚在对话页隐藏。

## 内容渲染

- `src/rehype-list-insert.mjs`：解析 `{% pages /%}` / `{% lists /%}` 插槽。
- `src/rehype-article-sections.mjs`：构建期把 H1/H2/H3 渲染为整页对话气泡——所有标题（H1 或 frontmatter `title`、H2、H3）都是右侧用户气泡，对应正文是左侧助手气泡；H2/H3 锚点 id 落在用户标题气泡内的语义标题上。列表插槽由 `rehype-list-insert.mjs` 直接展开为「标题用户气泡 + 简介助手气泡」消息行，再由本插件摊平进对话流，不生成目录。
- `src/components/ChatDialogCard.astro`：提供整页对话流的开场助手气泡与底部固定输入栏（输入栏 `fixed` 在页面最下方，宽度与正文列对齐）。卡片标题取 `content/<id>/site.config.json` 的 `name`，与站点名称、页头助手身份栏共用真源，分发后无需重写。最后一条对话气泡只保留一个「本页导览」TOC 分组（沉底，无居中空状态、无胶囊分组）：欢迎语「你好，我可以帮你检索全站内容，也能直接跳到本文章节。先看看这些：」作为分组说明写在标签下，链接列在说明后；仅当前页 H2 锚点（最多 3 条，点击滚到上方对应章节气泡）。预置条目「快捷入口」与 `chatPresets` 已删除。限制说明「结果来自站内目录 · 不生成新答案」是输入框下方脚注。提问后右侧用户提问气泡 + 左侧助手回复气泡追加到整页末尾，助手先显示「正在检索站内目录…」占位，再逐条流式输出命中条目，历史向上累积。每条回复仍是单行纯文字链接，显示标题、命中关键词片段与来源章节，点击整条跳转到目标页对应锚点；清空 / Escape / 点击外部恢复开场助手气泡。上下键导航、无结果态、`visualViewport` 软键盘适配与 reduced-motion 降级均保留。所有气泡统一采用导出图的科幻 HUD 视觉：半透明深色网格底、荧光边框与角标、扫描线和荧光色文字链接；气泡内不再绘制 `SYSTEM // PROMPT` 顶栏或 ✦站点名身份行（该信息只保留在固定顶栏 HUD，开场 TOC 气泡与正文/列表助手气泡完全同款），用户提问气泡与助手气泡同款，仅靠右侧对齐区分角色，不再使用青色实心。气泡头部「存图」按钮把当前可见内容渲染为 1280×720 PNG：**导出图与前端气泡视觉完全一致**——绘制时从气泡元素读取计算样式（背景色、边框、文字/链接/标签/顶栏颜色），复刻同一套半透明深蓝网格底、荧光青边框与四角装饰、扫描线、`SYSTEM // PROMPT` 顶栏 + 时间戳、✦ 头像 + 站点名、欢迎语、分组标签与纯文字荧光链接；前端改样式时导出图自动跟随。下载后可直接用于短剧/视频画中画。
  - 后期接真实 AI 只需替换脚本里的 `requestAssistantReply(query)`：入参查询字符串，返回 `Promise<Result[]>`，每条 `Result = { url, title, snippet, source }`；当前实现基于构建期静态索引做本地检索，无后端。输入防抖 260ms 复用未提交轮，Enter / 发送按钮提交当前轮（再按一次打开选中项），异步回调用递增 session 令牌取消，避免旧回答覆盖新提问。
  - 无障碍与容错：对话区 `aria-live="polite"` 播报逐条结果、思考占位 `role="status"`；`requestAssistantReply` reject 时助手气泡显示告警红感叹号 + ⚠「回复失败，请重试」，重试复用同一查询重新发起（`?kbfail=1` 模拟失败用于验收，接真实 AI 后移除）。打开页面与每次提问后都自动滚到最新；向上回看超过 220px 时，输入栏上方浮出「↓ 回到最新」终端胶囊按钮（rAF 节流 scroll 监听、居中对齐内容列、隐藏时 `aria-hidden=true`+`tabIndex=-1` 不参与无障碍树），点击平滑滚回最新一条并清除地址栏锚点，回到底部后自动隐藏。下一次提问会重新跟随到底。旧的「问助手」浮动按钮（`kb-ask-float`）未恢复。
  - 气泡口径：整页消息流不再套独立外壳边框；用户标题/提问气泡与助手气泡统一使用同一套半透明 HUD 网格/荧光边框/扫描线/四角角标，仅靠左右对齐区分角色；用户气泡按内容收缩（最多 86%），助手气泡占满内容列（100%）。`body.kb-chat-page .kb-chat-bubble` 统一写死 HUD 视觉，覆盖卡片类与气泡类叠加导致的 `::before` 错位小方框，四角角标统一为 `inset:6px`。对话文字 14px、辅助提示 12–13px，桌面输入框 14px、移动端输入框保留 16px 防 iOS 聚焦缩放。
  - 状态视觉：检索中显示等宽「正在检索站内目录…」+ 循环扫描条 `kb-chat-scan`；检索结果为前置荧光方块的引用行；失败为告警红 + ⚠ 文案 + 重试；命令行输入框前置 `›` 提示符。这些状态与全站深空终端语言一致，为后期接入真实 AI 预留，AI 接口契约 `requestAssistantReply` 未改。
  - 导出图口径：`src/chat-export-image.mjs` 用 Canvas 绘制科幻 HUD PNG，颜色经 `getComputedStyle` 从气泡读取，元素顺序/文案与前端逐项对齐；不出现前端已删除的「· 系统提示」大标题、独立面板或进度条。存图按钮统一为内联 SVG 相机图标（`.kb-camera-icon`），分两层：① 顶部 HUD 相机 = 只保存当前窗口可见的对话为一张 1280×N 长图（`renderConversationImage`，以固定顶栏下沿到输入栏上沿为可视区，按 USER//提问 与 SYSTEM//站点名 逐条交替拼接与视口相交的气泡及可见内容块，滚动后范围随之变化）；② 每条 AI 助手气泡相机 = 只保存该气泡所属内容为 1280×720 单卡（`renderAssistantBubbleImage`）。所有助手气泡（正文/列表/开场 TOC/动态搜索回复）右下角统一由 `ChatDialogCard.astro` 运行时注入操作条 `.kb-bubble-actions`（相机存图 + 复制纯文本 `.kb-bubble-action`），气泡预留 `padding-right` 不遮挡末行文字；复制调用剪贴板 API（失败降级 `execCommand`），内容为气泡可见纯文本（标题/欢迎语/链接显示文字，不含跳转地址与按钮文案），与导出取文一致。两类存图与复制共用事件委托与「生成中/已保存/已复制」反馈（临时文案不覆盖图标 SVG）。导出图自身仍按 HUD 视觉绘制 `SYSTEM // PROMPT` 顶栏 + 时间戳、✦ 头像 + 站点名，前端气泡内不再重复这些元素。
- 条目样式：开场气泡内只保留「本页导览」TOC 分组，导览链接与搜索结果都是 HUD 荧光青色纯文字链接，分组用 12px 荧光小标题标注；不再使用胶囊、单行横滑或 PC 滚轮映射。链接完整显示标题、长标题可换行；搜索结果行按命中片段截断，正文覆盖规则里两者统一为气泡内文字链接。导出提示图时搜索结果只取完整页面标题（最多 5 条），片段与来源仍留在页面气泡内。
- 配色令牌（`@theme`，科幻智能终端 / 深空终端风格）：全站 dark-first，浅色偏好下也保持深空，不提供浅色反转。主色 `--color-accent:#4de2ff`（荧光青）负责结构与交互，单一主色克制使用；`--color-bg:#06111f` 深空底 + body 极淡青网格与顶部光晕；`--color-panel:rgba(6,17,31,.76)` 半透明玻璃面板；`--color-ink:#e8faff` 高对比浅字（长文教程可读性优先，正文不加发光/不用等宽）；新增 `--color-alert:#ff8d8d` 仅用于失败/告警，`--font-mono-ui` 供状态栏/标签/命令行。顶栏为 `SYSTEM // PROMPT` HUD 系统提示条、页脚为 `SYS //` 状态行、卡片/对话卡/整页对话外壳带 L 形荧光角标与荧光描边、按钮切角等宽、输入框为方角终端命令行（前置 `›`）。`color-scheme` 固定 dark、`theme-color` 为 `#06111f`。方案与视觉稿见 `outputs/scifi-terminal-style-directions.html`、`outputs/scifi-terminal-style-plan.html`，验收见 `outputs/scifi-terminal-check.py`。
- `src/remark-code-label.mjs` / `src/rehype-code-block.mjs`：构建期把代码块包成带语言标签和复制按钮的代码卡；角标默认取 fence 语言，可用 ` ```js label="接口示例" ` 覆盖，复制动作由页面内联小脚本处理。
- `src/card-markup.mjs`：背景图标记、链接图片卡、竖线按钮。
- `src/rehype-external-links.mjs`：外链补 `target="_blank"` 与 `rel="noopener noreferrer"`。
- 页面 `<title>`、`description`、`og:title`、`og:description` 以及列表卡标题/摘要统一来自 Markdown frontmatter 的 `title` / `summary`。
- `src/components/ContentRoute.astro` 把正文与对话组件包进 `kb-conversation` 消息流（不再套独立外壳边框，整页由 `kb-page-frame` 统一包裹）；正文没有 H1 时由 frontmatter `title` 补用户气泡，H2/H3 标题各自成为用户气泡、正文为助手气泡；列表插槽条目拆成标题用户气泡 + 简介助手气泡。旧的「首屏对话卡 + 下方正文」、首屏引导和「问助手」浮动按钮已移除。
- 对话引导内容：开场气泡「本页导览」用 H2 锚点滚到上方对应章节气泡；搜索结果链接继续跳目标页对应锚点。反向的「向下查看正文 / 问助手」链路已删除。
- `src/content-sections.mjs`：正文 H1/H2/H3 章节锚点真源，搜索索引与对话卡「本页导览」共用；section 带 `level` 字段，导览只取 `level === 2`（仅 H2），锚点 id 仍由全部标题经 rehype slug 去重生成，保证索引 id、导览 id 与用户标题气泡 HTML id 一致。
- `src/pages/search-index.json.js`：构建期生成全站搜索索引，含 `title` / `summary` / `tags` / `url` 与正文 H1/H2/H3 锚点；分发时按站点裁剪并重写 URL 前缀，前端仍只请求 `/search-index.json`。
- 背景图只认竖线包裹的图片标记 `|![alt](url)|`（alt 可为空）；可写在标题里，也可单独写在卡片正文中。标记会从可见文字中移除，并作为所在卡片的背景。
- 普通 `![alt](url)` 仍是普通图片卡，不再自动转成背景；旧 `!(url)` 裸图语法已停用。

## 样式体系

- 全站样式已迁移到 Tailwind v4：`astro.config.mjs` 挂载 `@tailwindcss/vite`，`src/styles/site.css` 是唯一样式入口。
- `src/styles/site.css` 用 `@theme` 定义颜色、圆角、阴影、字体令牌；暗色通过覆盖同名令牌实现。旧版 1043 行手写选择器已移除。
- 组件样式全部沉淀为 `@utility kb-*`：Astro 组件与构建期 HAST 在保留原语义 class 的同时追加 `kb-*` utility class；语义 class 只作来源标记，不再承载样式。
- 整页对话流与外壳、HUD 顶栏、章节助手气泡、标题背景卡、代码卡、列表卡、404 页均走同一套 Tailwind 令牌与 utility，移动端断点、44px 触控目标与 reduced-motion 降级集中在一处维护。

## H5

- H5 真源在 `content/hk/h5/`，构建时原样复制到 `dist/hk/h5/`，不参与 Markdown 构建。
- H5 不做 SEO：不入 sitemap，页面统一 `noindex,nofollow`。
- H5 菜单真源为 `content/hk/h5/menu.json`；分发时 `/hk/h5/...` 重写为 `/h5/...`。

## 边界

- `dist/` 是唯一派生目录；`content/` 是唯一真源。子站在 `dist/<id>/` 原地改造，无 `publish/` 中间目录；根站直接使用 `dist/`。
- 未经批准不 commit / push；本地手动 push 使用 SSH，不重试旧 HTTPS 凭据；根站 GitHub 发布使用同仓 `GITHUB_TOKEN`，跨仓子站发布使用 `secrets.SITE_PAT`。
- `flowcard-site/`、`autoskill/`、`knowledge-skill/` 若存在 `SEALED.md`，禁止施工、提交或清理。
- 172 号卡前端 API 页依赖 `/api/flowcard/list`、`/api/flowcard/detail`；后端反向代理尚未部署。
