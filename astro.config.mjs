import { defineConfig } from 'astro/config';
import { unified } from '@astrojs/markdown-remark';
import tailwindcss from '@tailwindcss/vite';
import rehypeListInsert from './src/rehype-list-insert.mjs';
import rehypeArticleSections from './src/rehype-article-sections.mjs';
import rehypeCodeBlock from './src/rehype-code-block.mjs';
import rehypeExternalLinks from './src/rehype-external-links.mjs';
import remarkCodeLabel from './src/remark-code-label.mjs';
import { contentDevStatic } from './src/content-dev-static.mjs';
import { isSiteUrlConfigured, resolveSiteUrl } from './src/site.config.mjs';

// 统一站点只构建一次；默认域名来自 content/site.config.json，环境变量仍可覆盖。
const configuredUrl = resolveSiteUrl(process.env);
const site = isSiteUrlConfigured(configuredUrl) ? configuredUrl : undefined;

export default defineConfig({
  site,
  output: 'static',
  outDir: './dist',
  build: { format: 'directory' },
  // 保持 Astro 6 的 HTML 空白压缩行为，避免 inline 元素之间的空格变化。
  compressHTML: true,
  // content/ 下的可发布静态文件在 dev 由专用集成按同名路径直出；hook 只在 dev server 启动时触发，build 阶段不参与。
  // build 产物里的静态文件仍由 copy-static-assets 按同一套排除规则原样复制，与本集成无关。
  integrations: [contentDevStatic()],
  vite: {
    plugins: [tailwindcss()],
  },
  // 先替换列表占位符，再把 H1 用户气泡化、H2/H3 留在 AI 正文；代码块保持原始 pre/code，外链插件放末尾。
  markdown: {
    // Astro 7 默认改用 Sätteri；保留 unified pipeline 以继续支持现有 remark/rehype 插件。
    processor: unified({
      remarkPlugins: [remarkCodeLabel],
      rehypePlugins: [rehypeListInsert, rehypeArticleSections, rehypeCodeBlock, rehypeExternalLinks],
    }),
  },
});
