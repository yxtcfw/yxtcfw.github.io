// 构建期生成 sitemap.xml：URL 只来自 content 目录路由真源；h5/ 落地页明确不收录。
// 域名来自 src/site.config.mjs；占位期仍产出完整结构，但带醒目提示。
import { getContentRoutes } from '../content-routes.mjs';
import { siteOrigin, isSiteUrlConfigured, resolveSiteUrl } from '../site.config.mjs';

export function GET() {
  const resolved = resolveSiteUrl(process.env);
  const origin = siteOrigin(resolved);
  const configured = isSiteUrlConfigured(resolved);
  const routes = getContentRoutes().filter((route) => route.url && !route.url.includes('//'));

  const entries = routes.map((route) => {
    const published = route.meta?.published_at;
    const lastmod = published && !Array.isArray(published)
      ? `\n    <lastmod>${String(published).slice(0, 10)}</lastmod>`
      : '';
    return `  <url>\n    <loc>${origin}${route.url}</loc>${lastmod}\n  </url>`;
  });

  const warning = configured
    ? ''
    : `<!-- 占位域名：SITE_URL 仍为 ${resolved}，请在当前站点 site.config.json 填入真实域名后重建 -->\n`;
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n${warning}<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join('\n')}\n</urlset>\n`;

  return new Response(xml, {
    headers: { 'content-type': 'application/xml; charset=utf-8' },
  });
}
