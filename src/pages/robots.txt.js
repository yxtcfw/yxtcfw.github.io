// 构建期生成 robots.txt：允许全部抓取，声明 sitemap 绝对地址。
// 域名来自 src/site.config.mjs（环境变量优先）；占位期带醒目提示。
import { siteOrigin, isSiteUrlConfigured, resolveSiteUrl } from '../site.config.mjs';

export function GET() {
  const resolved = resolveSiteUrl(process.env);
  const origin = siteOrigin(resolved);
  const configured = isSiteUrlConfigured(resolved);
  const warning = configured
    ? ''
    : `# 占位域名：SITE_URL 仍为 ${resolved}，请在 src/site.config.mjs 填入真实域名后重建\n\n`;
  const body = `${warning}User-agent: *\nAllow: /\n\nSitemap: ${origin}/sitemap.xml\n# AI 站点地图 / 知识库：${origin}/llms.txt\n`;

  return new Response(body, {
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  });
}
