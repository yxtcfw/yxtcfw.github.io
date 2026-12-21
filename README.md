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

Markdown 中的列表插槽在构建期替换为静态卡片，零客户端脚本：

- `{% pages /%}`：当前目录下的非 `index.md` 条目页，不遍历子目录。
- `{% lists /%}`：当前目录的直接下级目录 `index.md`，不递归更深层级。

标题层级：本页正文的 H1 生成 hero 卡（`h1`）；列表插槽插入的卡片标题统一 `h2`——子文件夹 index（`{% lists /%}`）与同级非 index（`{% pages /%}`）都是 `h2`，不会与正文 H1 抢层级。

网格列数（`kb-article-grid`，单一 4 列底层网格）：H1 hero 与 H2 section 卡均 `grid-column: 1 / -1` 单列铺满；H3 subcard 在 PC 跨 2 列（两列并排）；≤900px 时网格降为 2 列、H3 跨 1 列，因此 H3 在 PC 与移动都保持双列。列表卡为 H2 语义，同样单列铺满。预览见 `outputs/article-grid-layout-preview.html`。

## 内容渲染

- `src/rehype-list-insert.mjs`：解析 `{% pages /%}` / `{% lists /%}` 插槽。
- `src/rehype-article-sections.mjs`：构建期把 H1/H2/H3 渲染为平级卡片，只按层级决定卡片尺寸，不生成目录。
- `src/components/ChatDialogCard.astro`：每个内容页的固定首卡，采用完整 AI 对话流（居中窄列、对话气泡在上、圆角输入区在下）。卡片标题取 `content/<id>/site.config.json` 的 `name`，与站点名称、页头品牌共用真源，分发后无需重写。开场就是一条真实的助手消息气泡（沉底，无居中空状态、无胶囊分组）：自然欢迎语「你好，我可以帮你检索全站内容，也能直接跳到本文章节。先看看这些：」+ 两组分行文字链接——「本页导览」（仅当前页 H2 锚点，最多 3 条，点击直达正文）与「快捷入口」（frontmatter `chatPresets`，最多 3 条，点击直达站内链接，不进入搜索索引）。限制说明「结果来自站内目录 · 不生成新答案」是输入框下方脚注。提问后右侧用户提问气泡 + 左侧助手回复气泡，助手先显示「正在思考」占位，再逐条流式输出命中条目，历史向上累积、结果区内部滚动。每条回复仍是单行纯文字链接，显示标题、命中关键词片段与来源章节，点击整条跳转到目标页对应锚点；清空 / Escape / 点击外部恢复开场助手气泡。上下键导航、无结果态、`visualViewport` 软键盘适配与 reduced-motion 降级均保留。助手气泡直接采用导出图的科幻 HUD 视觉：半透明深色网格底、荧光边框与角标、扫描线、`SYSTEM // PROMPT` 顶栏和荧光色文字链接，气泡头部标签与站点名一致（不显示「· 系统提示」）；用户提问气泡保持右侧蓝色，以区分角色。气泡头部「存图」按钮把当前可见内容渲染为 1280×720 PNG：**导出图与前端气泡视觉完全一致**——绘制时从气泡元素读取计算样式（背景色、边框、文字/链接/标签/顶栏颜色），复刻同一套半透明深蓝网格底、荧光青边框与四角装饰、扫描线、`SYSTEM // PROMPT` 顶栏 + 时间戳、✦ 头像 + 站点名、欢迎语、分组标签与纯文字荧光链接；前端改样式时导出图自动跟随。下载后可直接用于短剧/视频画中画。
  - 后期接真实 AI 只需替换脚本里的 `requestAssistantReply(query)`：入参查询字符串，返回 `Promise<Result[]>`，每条 `Result = { url, title, snippet, source }`；当前实现基于构建期静态索引做本地检索，无后端。输入防抖 260ms 复用未提交轮，Enter / 发送按钮提交当前轮（再按一次打开选中项），异步回调用递增 session 令牌取消，避免旧回答覆盖新提问。
  - 无障碍与容错：对话区 `aria-live="polite"` 播报逐条结果、思考占位 `role="status"`；`requestAssistantReply` reject 时助手气泡显示告警红感叹号 + ⚠「回复失败，请重试」，重试复用同一查询重新发起（`?kbfail=1` 模拟失败用于验收，接真实 AI 后移除）。历史累积后向上回看会出现「跳到最新」浮动按钮，贴近底部时新消息自动跟随、回看时不强行拽回。
  - 气泡口径：开场助手气泡与搜索回复气泡都占满内容列（100%），统一使用半透明 HUD 网格/荧光边框/扫描线；仅用户提问气泡按内容收缩（最多 86%）并使用右侧荧光青实心（深字）区分角色。对话文字 14px、辅助提示 12–13px，桌面输入框 14px、移动端输入框保留 16px 防 iOS 聚焦缩放。
  - 状态视觉：检索中显示等宽「正在检索站内目录…」+ 循环扫描条 `kb-chat-scan`；检索结果为前置荧光方块的引用行；失败为告警红 + ⚠ 文案 + 重试；命令行输入框前置 `›` 提示符。这些状态与全站深空终端语言一致，为后期接入真实 AI 预留，AI 接口契约 `requestAssistantReply` 未改。
  - 导出图口径：`src/chat-export-image.mjs` 用 Canvas 绘制「放大的助手气泡」，颜色经 `getComputedStyle` 从气泡读取，元素顺序/文案与前端逐项对齐；不出现前端已删除的「· 系统提示」大标题、独立面板或进度条。
- 条目样式：开场气泡内「本页导览」「快捷入口」与搜索结果都是 HUD 荧光青色纯文字链接，分组用 12px 荧光小标题标注；不再使用胶囊、单行横滑或 PC 滚轮映射。链接完整显示标题、长标题可换行；搜索结果行按命中片段截断，正文覆盖规则里两者统一为气泡内文字链接。导出提示图时搜索结果只取完整页面标题（最多 5 条），片段与来源仍留在页面气泡内。
- 配色令牌（`@theme`，科幻智能终端 / 深空终端风格）：全站 dark-first，浅色偏好下也保持深空，不提供浅色反转。主色 `--color-accent:#4de2ff`（荧光青）负责结构与交互，单一主色克制使用；`--color-bg:#06111f` 深空底 + body 极淡青网格与顶部光晕；`--color-panel:rgba(6,17,31,.76)` 半透明玻璃面板；`--color-ink:#e8faff` 高对比浅字（长文教程可读性优先，正文不加发光/不用等宽）；新增 `--color-alert:#ff8d8d` 仅用于失败/告警，`--font-mono-ui` 供状态栏/标签/命令行。顶栏为系统状态栏、页脚为 `SYS //` 状态行、卡片/对话卡带 L 形荧光角标与荧光描边、按钮切角等宽、输入框为方角终端命令行（前置 `›`）。`color-scheme` 固定 dark、`theme-color` 为 `#06111f`。方案与视觉稿见 `outputs/scifi-terminal-style-directions.html`、`outputs/scifi-terminal-style-plan.html`，验收见 `outputs/scifi-terminal-check.py`。
- `src/remark-code-label.mjs` / `src/rehype-code-block.mjs`：构建期把代码块包成带语言标签和复制按钮的代码卡；角标默认取 fence 语言，可用 ` ```js label="接口示例" ` 覆盖，复制动作由页面内联小脚本处理。
- `src/card-markup.mjs`：背景图标记、链接图片卡、竖线按钮。
- `src/rehype-external-links.mjs`：外链补 `target="_blank"` 与 `rel="noopener noreferrer"`。
- 页面 `<title>`、`description`、`og:title`、`og:description` 以及列表卡标题/摘要统一来自 Markdown frontmatter 的 `title` / `summary`。
- 对话卡固定为页面第一张卡（正文之前）；正文没有 H1 时不影响页面，H1/H2/H3 只是卡片尺寸层级，均可以有 0/1/多个。面包屑组件保留但不渲染。
- 页面引导链路：首屏底部「向下查看正文」提示上滑（滚动后隐藏，输入框聚焦时也让位）；进入正文后右下角「问助手」浮现，点击回到对话卡并带入视口上方最近的章节标题发起搜索，让内容引导对话；对话卡「本文导览」和搜索结果锚点让对话引导内容。
- `src/content-sections.mjs`：正文 H1/H2/H3 章节锚点真源，搜索索引与对话卡「本页导览」共用；section 带 `level` 字段，导览只取 `level === 2`（仅 H2），锚点 id 仍由全部标题经 rehype slug 去重生成，保证索引 id、导览 id 与正文 HTML id 一致。
- `src/pages/search-index.json.js`：构建期生成全站搜索索引，含 `title` / `summary` / `tags` / `url` 与正文 H1/H2/H3 锚点；分发时按站点裁剪并重写 URL 前缀，前端仍只请求 `/search-index.json`。
- 预选条目写法：在 frontmatter 加 `chatPresets` 数组，每条为 `显示文案|站内链接|补充说明`，链接写统一站点路径（带 `/hk/`），分发时自动重写；当前在「快捷入口」分组内最多显示 3 个显示文案胶囊，点击直达链接，补充说明仅保留配置兼容；未配置时使用组件默认条目。
- 背景图只认竖线包裹的图片标记 `|![alt](url)|`（alt 可为空）；可写在标题里，也可单独写在卡片正文中。标记会从可见文字中移除，并作为所在卡片的背景。
- 普通 `![alt](url)` 仍是普通图片卡，不再自动转成背景；旧 `!(url)` 裸图语法已停用。

## 样式体系

- 全站样式已迁移到 Tailwind v4：`astro.config.mjs` 挂载 `@tailwindcss/vite`，`src/styles/site.css` 是唯一样式入口。
- `src/styles/site.css` 用 `@theme` 定义颜色、圆角、阴影、字体令牌；暗色通过覆盖同名令牌实现。旧版 1043 行手写选择器已移除。
- 组件样式全部沉淀为 `@utility kb-*`：Astro 组件与构建期 HAST 在保留原语义 class 的同时追加 `kb-*` utility class；语义 class 只作来源标记，不再承载样式。
- 对话卡、分级卡片网格、标题背景卡、代码卡、列表卡、页头页脚、404 页均走同一套 Tailwind 令牌与 utility，移动端断点、44px 触控目标与 reduced-motion 降级集中在一处维护。

## H5

- H5 真源在 `content/hk/h5/`，构建时原样复制到 `dist/hk/h5/`，不参与 Markdown 构建。
- H5 不做 SEO：不入 sitemap，页面统一 `noindex,nofollow`。
- H5 菜单真源为 `content/hk/h5/menu.json`；分发时 `/hk/h5/...` 重写为 `/h5/...`。

## 边界

- `dist/` 是唯一派生目录；`content/` 是唯一真源。子站在 `dist/<id>/` 原地改造，无 `publish/` 中间目录；根站直接使用 `dist/`。
- 未经批准不 commit / push；本地手动 push 使用 SSH，不重试旧 HTTPS 凭据；根站 GitHub 发布使用同仓 `GITHUB_TOKEN`，跨仓子站发布使用 `secrets.SITE_PAT`。
- `flowcard-site/`、`autoskill/`、`knowledge-skill/` 若存在 `SEALED.md`，禁止施工、提交或清理。
- 172 号卡前端 API 页依赖 `/api/flowcard/list`、`/api/flowcard/detail`；后端反向代理尚未部署。
