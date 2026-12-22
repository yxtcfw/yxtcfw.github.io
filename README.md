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
- `content/site.config.json`：根站配置真源（名称、URL、仓库、分支、CNAME、菜单、页脚、非敏感 `aiChat` 配置），发布产物为 `dist/`。`url` 当前为 `https://yxtcfw.cn`，同时作为构建产物 canonical / sitemap origin 与面包屑首页地址真源。
- `content/CNAME`：根站域名真源，构建时原样复制到 `dist/CNAME`。
- `content/<id>/site.config.json`：子站配置真源（名称、菜单、域名、目标仓库、分支、页脚、非敏感 `aiChat` 配置），发布产物为 `dist/<id>/`。
- 面包屑首项「首页」：构建产物取根配置 `url` 拼成主站首页 `https://yxtcfw.cn/`；本地 dev 仍使用站内相对路径 `/`。该项只影响面包屑链接，不改变分发脚本对 `/<id>/` 前缀的站内重写。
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

标题层级：本页正文只有 H1 渲染成右侧用户气泡；frontmatter `title` 只作为元数据，不进正文或对话内容；H2/H3 保留为语义标题，显示在对应左侧助手气泡正文内并保留锚点 id。列表插槽插入的每条内容也按同一语义拆分：标题统一渲染为语义 H1 的右侧用户气泡，简介是左侧助手气泡，末尾以「查看全文」链接跳转，不再使用整卡覆盖链接或背景图卡。H1 不再是 hero 卡，标题不再嵌在正文卡片里，H2/H3 均可以有 0/1/多个。复制/导出的 MD 也由 `src/list-slot-markdown.mjs` 在构建期把同一批插槽展开为「# 条目标题 + 摘要 + 原文链接」，不残留 `{% ... %}` 占位符。

整页对话流（`kb-conversation`）：正文在前，页面总结助手气泡与底部固定输入栏在后，消息流不再套独立外壳边框；气泡内部改为安静的可读性面板（无网格、扫描线与气泡内角标），科幻感只保留在整页终端边框、HUD 顶栏与底部输入栏。`kb-page-frame` 是一整圈收窄到内容列窗口（居中，宽 `min(880px, 100% - 2×inset)`）的 fixed 终端边框（右上 + 左下 L 角标、荧光描边、网格底），把 HUD 顶栏、消息流、底部输入栏三者一起包进同一个科幻窗口——顶栏与输入栏同宽居中，左右/顶部保留 `--kb-frame-inset`（桌面 8px / 移动 6px），底部改用 `--kb-frame-bottom-inset: 0px` 让边框与输入栏贴合窗口底边；边框 `pointer-events:none` 只做描边不拦交互。打开页面默认滚到最新一条；点击总结气泡「本页导览」的 H1 锚点会平滑滚回上方对应标题用户气泡；只输入不发送时只刷新输入栏上方的联想词浮层（纯条目，不固化进对话、不写会话）；按 Enter / 发送则直接发起正式 AI 对话并清空输入框，回复自动滚到最新。顶栏替换为截图同款 HUD 提示条：左上角固定显示 `YXTCFW GITHUB IO`（不再从 canonical 或 `window.location.hostname` 解析），右上角显示当前页 frontmatter 的 `date · author`（旧运行时时间戳已删除），第二行保留 ✦ 助手身份 + 齿轮 AI 配置入口 + 相机存图 + 导出 MD + 清空本页对话，不再显示 `SYSTEM // PROMPT`；原导航菜单与页脚在对话页隐藏。

## 内容渲染

- `src/rehype-list-insert.mjs`：解析 `{% pages /%}` / `{% lists /%}` 插槽。
- `src/rehype-article-sections.mjs`：构建期把正文渲染为整页对话气泡——只有正文 H1 是右侧用户气泡，frontmatter `title` 只作为元数据不进正文；H2/H3 作为语义 `<h2 id>` / `<h3 id>` 留在左侧助手气泡正文内，锚点 id 与搜索索引、TOC 共用同一真源。列表插槽由 `rehype-list-insert.mjs` 直接展开为「标题用户气泡 + 简介助手气泡」消息行，再由本插件摊平进对话流，不生成目录。
- `src/components/ChatDialogCard.astro`：提供整页对话流的页面总结助手气泡与底部固定输入栏（输入栏 `fixed` 在页面最下方，宽度与正文列对齐）。卡片标题取 `content/<id>/site.config.json` 的 `name`，与站点名称、页头助手身份栏共用真源，分发后无需重写。最后一条对话气泡作为页面总结（沉底，无居中空状态、无胶囊分组）：「页面摘要」分组直接显示路由 frontmatter 的 `summary`，「本页导览」分组只列当前页 H1 锚点（最多 3 条，点击滚到上方对应用户标题气泡）；旧泛化欢迎语、预置条目「快捷入口」与 `chatPresets` 已删除。输入栏上方显示来自统一路由真源的面包屑，下方脚注已删除，输入框贴近终端边框底部。发送后右侧用户提问气泡 + 左侧助手回复气泡追加到整页末尾，助手先显示「正在生成回复…」占位，再输出普通阅读文本回复，可附带「参考来源」链接；输入态只在浮层列出站内联想词，点击条目跳转目标页对应锚点，不进入对话流。Escape / 点击输入区外部只关闭联想词浮层，不清空输入、不改对话流；上下键导航、无结果态、`visualViewport` 软键盘适配与 reduced-motion 降级均保留。气泡内部统一为可读性阅读面板：正文 15px / 行高 1.75，去掉网格、扫描线与四角角标；助手气泡使用深蓝阅读底色 + 左侧青色阅读指示条，用户气泡更紧凑并靠右对齐，二者不再「完全同款」。气泡内不再绘制 `SYSTEM // PROMPT` 顶栏或 ✦站点名身份行（该信息只保留在固定顶栏 HUD，页面总结 TOC 气泡与正文/列表助手气泡同款）。右下角相机把当前气泡渲染为 1280×720 PNG，顶部相机把当前可见对话渲染为 1280×N PNG：**导出图与前端气泡视觉一致**——绘制时从气泡元素读取计算样式（背景色、边框、文字/链接/标签/顶栏颜色），气泡内部使用安静深蓝阅读面板，外层保留荧光青终端边框与四角角标；前端改样式时导出图自动跟随。下载后可直接用于短剧/视频画中画。
  - 输入与发送严格分离：`input` 事件 260ms 防抖后只调用 `updateSuggestions(query)` 刷新 `#kb-chat-suggestions` 联想词浮层，不创建对话轮、不写会话；Enter / 发送按钮直接调用 `submitTurn(query)` 发起 AI 对话并清空输入框。AI 配置由用户点击顶栏齿轮自行填写，字段包含 `enabled`、`mode`、`endpoint`、`model`、`apiKey`、`systemPrompt`、`timeoutMs`，只写入当前浏览器 `localStorage`（键 `kb-ai-chat-config-v1`）；静态 `aiChat` 仅作为安全默认值，不携带密钥。发送时按用户配置分流：`auto` 优先桥接、其次浏览器直连；`direct` 用用户密钥直接 POST OpenAI 兼容接口，请求头 `Authorization: Bearer <用户密钥>`，请求体含 `model/messages/stream/temperature`，`messages` 内含系统提示词、最近 8 条历史，以及同一篇正常 Markdown 文章（七字段 frontmatter + 正文，末尾追加 `# 当前问题`）；不再使用 `<<<PAGE_CONTEXT>>>` 包裹或元数据说明段；`proxy` 走同源代理；`local` 或未配置时回退本地检索。输入态不创建对话轮，发送态新建正式对话轮，失败重试会移除失败轮后重新发起；中文整句无结果时回退相邻二字词宽松匹配；Escape 会阻止 search 输入框原生清空行为，只关闭浮层并保留输入；异步回调用递增 session 令牌与 `AbortController` 取消，避免旧回答覆盖新提问。桥接/代理请求载荷为 `{ query, history, context, config, signal }`，其中 `history` 只保留真实 AI 回复，`context` 取站内检索前 3 条，`pageContext` 是与复制/导出同源的正常 Markdown 文章。
  - 页面上下文、会话临时存储与 MD 复制/导出：`src/content-routes.mjs` 保留 `rawBody`；`src/list-slot-markdown.mjs` 构建期先把 `{% lists /%}` / `{% pages /%}` 展开为真实条目的标题、摘要与原文链接；`src/context-markdown.mjs` 再把页面生成一篇正常 Markdown 文章（七字段 frontmatter + 清洗后的正文，用户对话 H1、AI 回复正文）并写入 `.kb-dialogue[data-chat-page-context]`，发送 AI 对话时即把这篇文章作为上下文，末尾追加 `# 当前问题` 继续对话。真实用户提问与 AI 回复按页面路径写入 `sessionStorage`（键 `kb-ai-chat-session:<pathname>`，最多 60 条），刷新后恢复为气泡，关闭标签页后自动清空；输入态联想词不进入对话流，也不写入会话存储，AI 配置仍只存 `localStorage`。顶栏「复制 MD」与「导出 MD」共用 `currentArticleMarkdown()`：页面文章 + 本次新对话合并成同一篇 Markdown，下载文件名为 `<slug>.md`；新增用户消息写 H1，AI 回复写正文，来源单独列出，不再输出「页面内容 / 新对话」包裹层；「清空本页对话」删除当前路径会话并恢复页面总结。复制、导出与 AI 上下文前统一清洗密钥字段、`Bearer` 令牌、浏览器配置键以及 URL 中的 `token/agent_id/promoCode/code` 等参数，不导出 API Key、系统提示词或浏览器配置。
  - 项目级 Skill `kb-context-exporter`：把当前对话或站点导出的 md 规范化为同一篇正常 Markdown 文章，一次只输出一篇，默认写入 `outputs/context/<slug>.md`；只有显式要求写入站点时才进入 `content/`；输出前按同一七字段契约与安全清洗规则校验。
  - 无障碍与容错：对话区 `aria-live="polite"` 播报逐条结果、思考占位 `role="status"`；检索失败显示「检索失败，请重试」，对话失败显示「对话失败，请重试」，重试沿用同一模式；未配置 AI 时发送会明确回退为「未配置 AI 对话接口，以下为站内检索结果（非 AI 生成）」，不把检索结果伪装成 AI 回复（`?kbfail=1` 模拟失败用于验收）。打开页面与每次提问后都自动滚到最新；向上回看超过 220px 时，输入栏上方浮出「↓ 回到最新」终端胶囊按钮（rAF 节流 scroll 监听、居中对齐内容列、隐藏时 `aria-hidden=true`+`tabIndex=-1` 不参与无障碍树），点击平滑滚回最新一条并清除地址栏锚点，回到底部后自动隐藏。下一次提问会重新跟随到底。旧的「问助手」浮动按钮（`kb-ask-float`）未恢复。
  - 气泡口径：整页消息流不再套独立外壳边框；气泡内部统一关闭网格、扫描线与 `::before`/`::after` 角标，避免卡片类与气泡类叠加导致错位小方框。用户气泡按内容收缩（最多 82%），助手气泡占满内容列（100%），靠左右对齐、底色与圆角区分角色；助手气泡正文 15px / 行高 1.75，列表插槽摘要完整显示不再两行截断。桌面输入框 14px、移动端输入框保留 16px 防 iOS 聚焦缩放。
  - 状态视觉：输入态显示联想词浮层与「站内联想 · ENTER 发起对话」；对话中显示「正在生成回复…」；AI 回复为普通阅读段落；失败为告警红 + ⚠ 文案 + 重试；命令行输入框前置 `›` 提示符。AI 接口契约见下方「AI 对话接口配置」。
  - 导出图口径：`src/chat-export-image.mjs` 用 `html2canvas-pro` 直接截取真实页面，不再自绘对话卡，元素顺序/文案与前端逐项对齐；气泡内部不再绘制网格、径向光晕与扫描线，只保留左侧阅读指示条，荧光边框与四角角标仅作为终端外框；不出现前端已删除的「· 系统提示」大标题、独立面板或进度条。存图按钮统一为内联 SVG 相机图标（`.kb-camera-icon`），分两层：① 顶部 HUD 相机 = 只保存当前窗口可见的对话为一张 1280×N 长图（`renderConversationImage`，以固定顶栏下沿到输入栏上沿为可视区，按 USER//提问 与 SYSTEM//站点名 逐条交替拼接与视口相交的气泡及可见内容块，滚动后范围随之变化）；② 每条 AI 助手气泡相机 = 只保存该气泡所属内容为 1280×720 单卡（`renderAssistantBubbleImage`）。所有助手气泡（正文/列表/总结 TOC/动态 AI 回复）统一由 `ChatDialogCard.astro` 在气泡外部注入操作条 `.kb-bubble-actions-outside`（相机存图 + 复制 Markdown），相机与复制共用 `.kb-bubble-action` 同一套边框、尺寸与 hover 样式，气泡正文不预留右侧操作位；`collectAssistantMarkdown()` 序列化为正常 Markdown 并优先写 `text/markdown` MIME，失败降级纯文本，代码块、表格、链接地址与导览均保留。两类存图与复制共用事件委托与「生成中/已保存/已复制」反馈（临时文案不覆盖图标 SVG）。导出图顶栏从 `[data-chat-hud-host]` 读取并复用 HUD 固定标识 `YXTCFW GITHUB IO`、✦ 头像 + 站点名，不再绘制 `SYSTEM // PROMPT` 或实时时间戳，前端气泡内也不重复这些元素。
- 条目样式：最后气泡内是「页面摘要」+「本页导览」两组，导览链接与联想词条目都是 HUD 荧光青色纯文字链接，分组用 12px 荧光小标题标注；不再使用胶囊、单行横滑或 PC 滚轮映射。导览链接完整显示标题、长标题可换行；联想词浮层条目按命中片段截断，只存在于独立浮层，不进入对话流，也不进入导出图。
- 配色令牌（`@theme`，科幻智能终端 / 深空终端风格）：明暗双主题共用同一套终端结构，随系统 `prefers-color-scheme` 切换。深色默认令牌为荧光青 `#4de2ff` + 深空底 `#06111f` + 浅字 `#e8faff`；深色偏好加深底色至 `#030c17`；浅色偏好切换为冷白终端（底 `#eef4f8`、面板近白、字 `#10293c`、强调色 `#087f9c`），网格、角标与 HUD 结构保留，只替换语义令牌值。`--color-alert` 仅用于失败/告警，`--font-mono-ui` 供状态栏/标签/命令行。顶栏为固定标识 HUD 提示条（`YXTCFW GITHUB IO`，不再显示 `SYSTEM // PROMPT`）、对话页页脚状态行隐藏、整页终端边框带 L 形荧光角标与荧光描边且底边贴合窗口（气泡内部已关闭角标与网格）、按钮切角等宽、输入框为方角终端命令行（前置 `›`）。`color-scheme` 随主题切换，`theme-color` 深色 `#030c17` / 浅色 `#eef4f8`。方案与视觉稿见 `outputs/scifi-terminal-style-directions.html`、`outputs/scifi-terminal-style-plan.html`，验收见 `outputs/scifi-terminal-check.py`。
- `src/remark-code-label.mjs` / `src/rehype-code-block.mjs`：代码块保持原始 `<pre><code>` 样式；`label="..."` meta 仍会写入哨兵，但构建期只负责清除哨兵，不再生成代码卡外壳、语言角标或复制按钮，页面内联代码复制脚本也已删除。
- `src/card-markup.mjs`：背景图标记、链接图片卡、竖线按钮。
- `src/rehype-external-links.mjs`：外链补 `target="_blank"` 与 `rel="noopener noreferrer"`。
- 页面元数据统一为 frontmatter 七字段 `title` / `summary` / `category` / `tags` / `keywords` / `date` / `author`，顺序即真源契约。`title` 与 `summary` 同时供 `<title>`、`description`、`og:*`、列表卡与最后一条助手气泡使用；`category` / `tags` / `keywords` 是分类与检索标签；`date` 生成 sitemap `lastmod`、列表卡日期并在 HUD 右上角显示；`author` 在 HUD 右上角显示。`kind` 由 `index.md` 路径推导，不再写入 frontmatter；旧 `slug`、`published_at`、`meta description` 已移除，原 `meta description` 合并进 `summary` 成为唯一页面摘要真源。
- `src/components/ContentRoute.astro` 把正文与对话组件包进 `kb-conversation` 消息流（不再套独立外壳边框，整页由 `kb-page-frame` 统一包裹）；正文 H1 以自己的文本做用户气泡并带锚点 id；没有 H1 时不补用户气泡，frontmatter `title` 只作为元数据；H2/H3 标题保留在助手气泡正文内，正文为助手气泡；列表插槽条目拆成标题用户气泡 + 简介助手气泡。旧的「首屏对话卡 + 下方正文」、首屏引导和「问助手」浮动按钮已移除。
- 页面总结内容：最后气泡的「页面摘要」取路由 frontmatter `summary`，「本页导览」只收 H1 锚点，滚到上方对应用户标题气泡；点击联想词条目跳目标页对应锚点。反向的「向下查看正文 / 问助手」链路已删除。
- `src/content-sections.mjs`：正文 H1/H2/H3 章节锚点真源，搜索索引与对话卡「本页导览」共用；section 带 `level` 字段，导览只取 `level === 1`（仅 H1），锚点 id 仍由全部标题经 rehype slug 去重生成，保证索引 id、导览 id 与对应语义标题 HTML id 一致（H1 在用户气泡内，H2/H3 在助手气泡内）。
- `src/pages/search-index.json.js`：构建期生成全站搜索索引，含 `title` / `summary` / `tags` / `url` 与正文 H1/H2/H3 锚点；分发时按站点裁剪并重写 URL 前缀，前端仍只请求 `/search-index.json`。
- AI 对话接口配置：`content/<id>/site.config.json` 的 `aiChat` 只提供安全默认值，只接受白名单字段 `enabled`、`mode`、`provider`、`endpoint`、`model`、`stream`、`systemPrompt`、`timeoutMs`；`src/site-loader.mjs` 在构建期拒绝 `apiKey`、`token`、`secret`、`authorization`、`accessToken`、`accessKey`、`password`、`credential` 等敏感字段，并限制 `endpoint` 只能同源相对路径、https 地址或本机开发地址。实际 AI 配置由用户在前端面板自行填写，仅保存在当前浏览器 `localStorage`（`kb-ai-chat-config-v1`）；密钥不进入静态配置、Markdown、仓库与构建产物。`mode` 取 `auto` / `direct` / `bridge` / `proxy` / `local`：`auto` 优先 `window.__KB_AI__.chat()`（油猴脚本或个人扩展注入），否则用用户密钥直连 OpenAI 兼容接口，再否则回退本地检索；`direct` 用浏览器直连；`bridge` 走用户脚本桥接；`proxy` 走同源服务端代理；`local` 只做站内检索回退。直连响应兼容 OpenAI 风格 `choices[0].message.content` 与 `{ text, sources }` / `{ reply }` / `{ answer }`；若接口不允许浏览器跨域，应改用桥接模式。调研结论见 `outputs/ai-chat-integration-research-20261222.md`。
- 背景图只认竖线包裹的图片标记 `|![alt](url)|`（alt 可为空）；可写在标题里，也可单独写在卡片正文中。标记会从可见文字中移除，并作为所在卡片的背景。
- 普通 `![alt](url)` 仍是普通图片卡，不再自动转成背景；旧 `!(url)` 裸图语法已停用。

## 样式体系

- 全站样式已迁移到 Tailwind v4：`astro.config.mjs` 挂载 `@tailwindcss/vite`，`src/styles/site.css` 是唯一样式入口。
- `src/styles/site.css` 用 `@theme` 定义颜色、圆角、阴影、字体令牌；明暗主题通过 `@media (prefers-color-scheme)` 覆盖同名令牌实现，终端外壳与气泡另有 `--kb-chrome-*`、`--kb-user-bubble-bg`、`--kb-assistant-bubble-bg` 语义令牌。旧版 1043 行手写选择器已移除。
- 组件样式全部沉淀为 `@utility kb-*`：Astro 组件与构建期 HAST 在保留原语义 class 的同时追加 `kb-*` utility class；语义 class 只作来源标记，不再承载样式。
- 整页对话流与外壳、HUD 顶栏、章节助手气泡、标题背景卡、原始代码块、列表卡、404 页均走同一套 Tailwind 令牌与 utility，移动端断点、44px 触控目标与 reduced-motion 降级集中在一处维护。

## H5

- H5 真源在 `content/hk/h5/`，构建时原样复制到 `dist/hk/h5/`，不参与 Markdown 构建。
- H5 不做 SEO：不入 sitemap，页面统一 `noindex,nofollow`。
- H5 菜单真源为 `content/hk/h5/menu.json`；分发时 `/hk/h5/...` 重写为 `/h5/...`。

## 边界

- `dist/` 是唯一派生目录；`content/` 是唯一真源。子站在 `dist/<id>/` 原地改造，无 `publish/` 中间目录；根站直接使用 `dist/`。
- 未经批准不 commit / push；本地手动 push 使用 SSH，不重试旧 HTTPS 凭据；根站 GitHub 发布使用同仓 `GITHUB_TOKEN`，跨仓子站发布使用 `secrets.SITE_PAT`。
- `flowcard-site/`、`autoskill/`、`knowledge-skill/` 若存在 `SEALED.md`，禁止施工、提交或清理。
- 172 号卡前端 API 页依赖 `/api/flowcard/list`、`/api/flowcard/detail`；后端反向代理尚未部署。
