# 内容目录

源码真源为 `yxtcfw/yxtcfw.github.io@main`，所有静态产物统一发布到各自配置仓库的 `gh-pages` 分支。

本项目构建为**一个统一站点**。`content/` 是唯一内容根。所有带 `site.config.json` 的站点都会被发现：根站 `content/site.config.json` 与各一级文件夹 `content/<id>/site.config.json`。发现后仍只做一次统一构建，不是每个配置单独构建。

## 路由规则

- `index.md`：根站首页，构建为 `dist/index.html`。
- `site.config.json`：根站配置真源，纳入发现矩阵，发布产物为 `dist/`。
- `CNAME`：根站域名真源，构建时原样复制到 `dist/CNAME`。
- `<id>/index.md`：子站首页，统一站点路由为 `/<id>/`，分发后为 `/`。
- `<id>/**/*.md`：按目录层级输出为 HTML，统一站点路由带 `/<id>/` 前缀。
- 其他非 md 文件：原样复制到 `dist/<id>/`，例如 `h5/`、CNAME、图片；本地 dev 也按同名 URL 路径直出。

## 站点配置

根站配置在 `content/site.config.json`，子站配置在 `content/<id>/site.config.json`（例如 `content/hk/`）。配置声明站点名称、菜单、域名、目标仓库、发布分支和页脚；子站文件夹名就是 id，必须与配置中的 `id` 一致。根站 id 固定为 `root`，发布产物是 `dist/`；子站发布产物是 `dist/<id>/`。

子站目录内的规则：

- `*.md` 构建成同路径 HTML；
- 其他文件原样复制到构建产物；
- `site.config.json` 不进入产物；
- `h5/` 下的页面不参与 Markdown 构建，只作为静态文件复制；
- 站内绝对链接在统一站点中带 `/<id>/` 前缀，分发时由 `scripts/distribute-site.mjs` 重写回仓库根路径。

根站目录内的 `CNAME` 会原样复制到 `dist/CNAME`；根站链接不做前缀重写，直接发布统一站点产物。

新增子站只需复制一个文件夹、改好配置并写入内容，不需要修改构建器代码。构建仍只执行一次；发布时根站直接发布 `dist/`，子站按文件夹原地分发后发布。

## 页面元信息

每篇 Markdown 的 frontmatter 只保留以下七个字段，顺序即真源契约：

```yaml
---
title: 页面标题
summary: 页面摘要
category: 内容分类
tags: [标签一, 标签二]
keywords: [关键词一, 关键词二]
date: 2026-12-22
author: 作者名称
---
```

- `title`：页面 `<title>`（带站点名后缀）、`og:title`、面包屑当前项、列表卡标题。
- `summary`：页面 `meta description`、`og:description`、列表卡摘要、最后一条助手气泡的「页面摘要」；旧 `meta description` 已合并进此字段，页面总结不再另设字段。
- `category`：内容分类，供后续按类聚合与检索使用。
- `tags` / `keywords`：标签与关键词数组，供搜索索引与页面匹配使用。
- `date`：页面生成日期，生成 sitemap `lastmod`、列表卡日期，并在 HUD 右上角与作者一起显示。
- `author`：作者名称，在 HUD 右上角显示。
- `kind` 不再写入 frontmatter，由 `index.md` 路径推导；旧 `slug`、`published_at`、`meta description` 已移除。
- 正文可以有多个 H1，每个 H1 都是一条用户对话气泡并带锚点；H2/H3 保留在 AI 气泡正文内。正文没有 H1 时由 `title` 补出用户气泡。

## AI 对话上下文与 MD 导出

- 页面 Markdown 正文是 AI 对话上下文的唯一真源。构建期先把 `{% lists /%}` / `{% pages /%}` 插槽展开为真实条目的标题、摘要与原文链接，再生成 `pageContext` = 一篇正常 Markdown 文章（七字段 frontmatter + 清洗后的正文，用户对话 H1、AI 回复正文），前端放进 `.kb-dialogue[data-chat-page-context]`；发送 AI 对话时把这篇文章作为上下文，末尾追加 `# 当前问题` 继续对话，不再使用元数据说明段或 `<<<PAGE_CONTEXT>>>` 包裹。
- 真实用户提问与 AI 回复按页面路径写入浏览器 `sessionStorage`（键 `kb-ai-chat-session:<pathname>`），刷新后恢复；输入态联想词只刷新独立浮层，不进入对话流，也不写入会话存储；发送后直接调用 AI 对话并清空输入框；AI 配置仍只存 `localStorage`，密钥不进入会话存储。
- 顶栏「复制 MD」与「导出 MD」共用同一篇 Markdown：页面文章 + 本次新增对话；下载文件名为 `<slug>.md`，复制内容与下载内容逐字一致。新增用户消息写 H1，AI 回复写正文，参考来源单独列出；即使没有新对话，也仍然是完整页面文章，不输出「页面内容 / 新对话」包裹层或空会话提示。
- 进入上下文、复制与导出文件前统一清洗密钥字段、`Bearer` 令牌、浏览器配置键以及 URL 中的 `token/agent_id/promoCode/code` 等推广参数；不导出 API Key、系统提示词、浏览器配置或推广参数。项目级 Skill `kb-context-exporter` 也按同一契约单篇输出。

## 背景图语法

背景图使用竖线包裹的图片标记：

```md
|![说明文字](https://example.com/banner.jpg)|
```

alt 可以留空：

```md
|![](https://example.com/banner.jpg)|
```

- 标记可以写在 H1/H2/H3 标题里，也可以单独写在卡片正文中；标记会从可见文字中移除，并作为所在卡片的背景图。
- 普通 `![alt](url)` 仍是普通图片卡，不会自动变成背景。
- 旧 `!(url)` 裸图语法已停用。

## 列表插槽

Markdown 中的列表插槽在构建期替换为静态对话气泡：

- `{% pages /%}`：插入当前目录下的非 `index.md` 条目页，不遍历子目录。
- `{% lists /%}`：插入当前目录的直接下级目录 `index.md`，不递归更深层级。

页面渲染由 `src/rehype-list-insert.mjs` 负责；`pageContext`、复制 MD 与导出 MD 由 `src/list-slot-markdown.mjs` 用同一批路由条目展开为「# 条目标题 + 摘要 + 原文链接」，因此导出内容里不再出现插槽占位符。
