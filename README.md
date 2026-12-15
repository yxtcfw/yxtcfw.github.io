# kb-project

当前定位：**Astro 静态内容站 + 数据层处理插件**。  
数据真源由人工或外部流程维护，Python 脚本只做清洗、派生和校验并输出到 `data/`；Astro 只消费构建期数据并把 `content/` 下的 Markdown 渲染为静态页面。实时六平台 API 选卡能力保留在 `hao-card-ai-picker` Skill 中，项目内不再保留采集脚本。已移除 Vue 工具页与 promo 单文件落地页；6 个平台的 H5 落地页以自包含 HTML 形式保留。

## 当前范围

- `plugins/kb-data/`：数据层处理插件。
  - `python/process.py`：9 个子命令统一入口（地区清洗、标题清洗、FAQ/knowledge 转换等）；默认 dry-run、零写盘，必须显式 `--apply` 才落盘。
  - `python/build.py`：从真源构建 `data/` 派生数据；`python/verify.py` 做临时副本数据构建校验，`tests/` 存在时附带 Python 单测。
  - `data-source/`：真源，含 entries、faqs、knowledge-source 与 schema；派生数据在站点 `data/`，最终产物由脚本直接写入 `data/`，不保留前端过程产物。
- `data/`：最终派生数据，含 index、export、knowledge、schema 与 manifest。前端专用 `public/knowledge-bodies.json` 已删除。
- `astro.config.mjs` + `src/`：Astro 5 静态内容站。首页 `/`、合集列表 `/<folder>/`（文章列表为 `/districe/`，6 个平台目录直接在 `content/` 根下）；正文随 `content/` 目录层级输出，如 `/districe/<slug>/`、`/lm3/ent-xxx/`，`index.md` 为合集页，其他 Markdown 为条目页。旧的 `/articles/` 菜单已改指 `/districe/`，不再保留空路由。
- `src/rehype-*.mjs` + `src/card-markup.mjs`：构建期 Markdown 渲染链，负责列表占位符、H2/H3 文章卡、H1 首卡、图片/链接图片卡、竖线按钮、卡内链接箭头、整卡蓝边框与外链安全属性。
- `src/styles/site.css`：全站正文卡片样式；已移除 Vue 工具页、筛选下拉、商品卡、详情弹层、表格视图与统计视图样式。
- `src/site.config.mjs`：站点配置真源（域名、站点名、语言、header 菜单）。改这里的 `SITE_URL` 即全站联动 canonical / og:url / sitemap / robots；环境变量 `SITE_URL` 优先，便于部署注入。`SITE_BRAND`（左上角文字与地址）与 `NAV_ITEMS`（导航菜单）也在这里维护。
- `src/pages/sitemap.xml.js` + `robots.txt.js`：构建期零依赖生成 sitemap/robots；sitemap 只收录 `content/` 路由真源，不收录根目录 `h5/` 落地页；`public/` 下另含 favicon.svg、apple-touch-icon.png、site.webmanifest。
- `content/`：人工维护的 Markdown 内容源；6 个平台目录（flowcard/haoka87/haomifi/kakatx/lm3/xv1）直接位于根下，分类目录 regions/operators/tiers 亦在根下；首页与合集页通过 `{% list entries /%}` / `{% list collections /%}` 在构建期插入列表。
- `docs/`：数据契约与检索选型文档。`outputs/`：历史调研与验收报告；`outputs/backups/` 为封存快照，不施工、不清理。

已删除功能：

- Vue 工具页 `/table/`、Vue SFC、`@astrojs/vue` / `vue` 依赖。
- 单文件 promo/landing.html（未恢复）；模板化 H5 生成链与 `src/landing/` 已删除，`plugins/kb-landing/` 仅负责把根 `h5/` 静态页复制到产物并提供 dev 路由。
- 前端专用 `public/knowledge-bodies.json` 与 knowledge bodies 导出钩子。
- `tests/` 目录与 `npm test` 脚本；CI 只保留数据构建校验与站点构建。
- 项目内数据采集代码：`fetch.py`、`refresh_cards.py`、`export_cards.py`、`collectors/catalog/`、定时刷新工作流与用户油猴脚本；实时选卡使用 `hao-card-ai-picker` Skill。

## 命令

```bash
PY=/home/yx/.workbuddy/binaries/python/envs/default/bin/python

# 数据层构建（Astro build/dev 会自动调用）
$PY plugins/kb-data/python/build.py --root .
$PY plugins/kb-data/bin/prepare-data.mjs
KB_PYTHON=$PY npm run build:data

# 数据清洗（默认 dry-run；--apply 必须显式给出）
$PY plugins/kb-data/python/process.py --help
$PY plugins/kb-data/python/process.py classify-regions --root .
$PY plugins/kb-data/python/process.py normalize-multisource --root . --apply

# 检索
$PY plugins/kb-data/python/search.py "关键词" --root . --type all --k 5

# 一键校验（无 tests/ 时只做临时副本数据构建）
$PY plugins/kb-data/python/verify.py --root .

# Astro 内容站
npm install
npm run build     # 自动重建 data/，输出静态站点到 dist/，并生成 AI 站点地图
npm run build:ai  # 仅从 content/ 重建 AI 站点地图与知识库产物
npm run dev       # 本地预览
npm run preview   # 预览构建产物
```

## AI 站点地图 / 知识库

- `scripts/build-ai-sitemap.mjs` 是构建器，从 `content/` 路由真源生成产物；零网络、不写回 `content/` 或 `data/`，只写 `dist/`。
- 产物：`/llms.txt`（AI 站点地图 / 导读）、`/llms-full.txt`（全站知识库正文）、`/ai-index.json`（结构化索引）、`/ai-prompt.txt`（可复制 Prompt），以及每个页面同路径的 `index.md` Markdown 镜像。
- `llms.txt` 遵循 v2.1 结构：H1 站点名 + 简短 blockquote + `Base URL:` + H2 分区；内容链接指向同路径 `index.md`，全量语料入口标注为按需读取。
- 任意 AI 网站拿到 `https://hk.yxtcfw.cn/` 后，可经 `robots.txt` 注释、页面 `<link rel="describedby">`、页脚链接或直接访问 `/llms.txt` 发现入口；需要全文时再读 `/llms-full.txt`。
- H5 落地页继续不进 sitemap、不进 AI 知识库；AI 引用需保留页面 URL 与发布日期，资费 / 地区 / 年龄以官方下单页实时校验为准。

## 站点配置（SEO）

- 部署前把 `src/site.config.mjs` 的 `SITE_URL` 改成真实域名（含 `https://`、末尾无斜杠）；也可在构建时注入环境变量 `SITE_URL`（优先级更高）。
- 占位期（`https://example.com`）：不输出 canonical / og:url，sitemap / robots 仍生成但顶部带"占位域名"提示，避免把权重指向占位域名。
- 填入真实域名后：canonical / og:url / sitemap `loc` / robots `Sitemap` 四处自动联动，无占位提示。
- favicon / apple-touch-icon / webmanifest 在 `public/`，`BaseLayout.astro` 统一引用；本次不含 og:image、twitter 卡片与 JSON-LD。

## H5 平台落地页（根目录 h5/ 直接维护）

- `h5/<id>.html` 是唯一人工源：6 个自包含静态 HTML（CSS/JS 内联），直接编辑即可；无模板、无生成脚本、无 `npm run build:h5`。页面结构源自一次性参考页本地化，已剥离参考站品牌、二维码、统计脚本与原文案，除 iframe 目标与共享菜单 JSON 外不请求外部资源。
- `h5/menu.json` 是 6 个落地页共用的全屏菜单配置源：顶层为分类数组，每个分类含 `name` 与 `links` 数组，链接项含 `label` / `url`；`url` 为空时渲染纯文本。页面「三」按钮打开全屏菜单，右上角 `×` 关闭，菜单内容通过 `/h5/menu.json` 加载；菜单不嵌 iframe，xv1 仍保持 0 iframe。后续增减分类或链接只改这一份 JSON。
- `plugins/kb-landing/` 在构建期把 `h5/<id>.html` 原样复制到 `dist/h5/<id>.html`、把 `h5/menu.json` 原样复制到 `dist/h5/menu.json`；dev 期由 pre 中间件提供 `/h5/<id>.html` 与 `/h5/menu.json`（`application/json; charset=utf-8`）；`npm run build` 不覆盖 `h5/` 源文件。
- 落地页明确不做 SEO：不写入 sitemap，页面内移除 `keywords` / `description` / `canonical`，统一加 `noindex,nofollow`；`robots.txt` 不做 `Disallow: /h5/`，以免阻止抓取后无法读取 `noindex`。
- xv1 官方域名此前确认不可访问，`h5/xv1.html` 是无 iframe 的提示页（URL `/h5/xv1.html`）；其余 5 平台首屏 iframe 指向各平台官方入口。
- 322 条套餐详情页的「前往官方办理页」按钮统一指向 `/h5/<id>.html`；官方入口只写在对应 `h5/<id>.html` 与备份中，不再写入详情页。
- 旧路径 `/<id>/h5.html`、`/<id>/h5/` 不再产出，dev 与产物均 404。

## Header 菜单配置

- 菜单真源在 `src/site.config.mjs`：`SITE_BRAND`（左上角文字 `label` 与地址 `href`）、`NAV_ITEMS`（导航项数组）由 `BaseLayout.astro` 构建期遍历渲染，无客户端脚本。
- 菜单项字段：`label`（显示文字）、`href`（站内路径或站外 http(s) URL）、`enabled`（`false` 时下架不渲染）、`external`（`true` 强制按外链处理）。站外项自动补 `target="_blank"` + `rel="noopener noreferrer"`。
- 当前页高亮 `aria-current="page"` 用前缀匹配：站内 `/districe/` 在 `/districe/xxx/` 下也高亮；首页 `/` 仅精确匹配 `/`，避免全站高亮首页；站外项不高亮。
- 样式沿用 `.topbar` / `.brand` / `.topbar nav a` 现有规则，无需改 CSS。

## 数据纪律

- **单一源**：只有 `plugins/kb-data/data-source/` 与 `content/**/*.md` 需要人工维护，`data/` 与 `dist/` 都是派生。
- **产出到 data**：采集与处理脚本的最终产物只写 `data/`；不生成前端专用中间资源。
- **正文不进 JSON**：条目索引只含元数据，knowledge 正文保留在 `data/content/`，不进索引。
- **三态纪律**：`observed` / `inferred` / `missing` 互斥，`mode=fallback` 必须显式可读。
- **零网络默认**：`process.py` 默认 dry-run；联网与写盘必须显式传参。
- **零第三方依赖**：Python 脚本只用标准库；Node 侧依赖仅 Astro 与 zod。
- **外链安全**：Markdown 构建期统一补 `target="_blank"` 与 `rel="noopener noreferrer"`。

## 边界

- 项目非 Git 工作区，不 commit / push。
- `flowcard-site/`、`autoskill/`、`knowledge-skill/` 若存在 `SEALED.md`，禁止施工、提交或清理。
- 真实浏览器截图/点击回归未做；验收以构建产物、数据构建校验与 DOM 检查为准。
