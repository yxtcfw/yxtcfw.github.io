import { defineConfig } from 'astro/config';
import rehypeListInsert from './src/rehype-list-insert.mjs';
import rehypeArticleSections from './src/rehype-article-sections.mjs';
import rehypeExternalLinks from './src/rehype-external-links.mjs';
import { kbDataIntegration } from './plugins/kb-data/index.mjs';
import { kbLandingIntegration } from './plugins/kb-landing/index.mjs';
import { isSiteUrlConfigured, resolveSiteUrl } from './src/site.config.mjs';

// 站点域名真源在 src/site.config.mjs（环境变量优先）。占位或非法时不设 site，
// BaseLayout 不输出 canonical / og:url，避免指向占位域名。
const configuredUrl = resolveSiteUrl(process.env);
const site = isSiteUrlConfigured(configuredUrl) ? configuredUrl : undefined;

export default defineConfig({
  site,
  output: 'static',
  build: { format: 'directory' },
  // 先替换列表占位符，再把 H2/H3 文章化；列表插槽作为顶层边界不被章节卡包裹。
  // 外链插件放末尾，统一处理正文链接、整卡链接、overlay 与插入卡内的链接。
  markdown: { rehypePlugins: [rehypeListInsert, rehypeArticleSections, rehypeExternalLinks] },
  integrations: [kbDataIntegration(), kbLandingIntegration()],
});
