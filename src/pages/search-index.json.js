// 构建期生成对话卡搜索索引：只收录 content/ 内容页的 title/summary/tags/url 与正文 H1/H2/H3 锚点。
// 对话卡预选条目（chatPresets）与 H5 落地页都不进索引。
// 统一站点产出全站索引；分发时由 distribute-site.mjs 按站点裁剪并去掉 /<id>/ 前缀，
// 因此前端在任何站点都只 fetch /search-index.json，无需感知自己属于哪个站点。
import { getContentRoutes } from '../content-routes.mjs';
import { getContentSections } from '../content-sections.mjs';

export function GET() {
  const items = getContentRoutes()
    .filter((route) => route.url && !route.url.includes('//'))
    .map((route) => ({
      title: String(route.title || ''),
      summary: String(route.summary || ''),
      tags: Array.isArray(route.meta?.tags)
        ? route.meta.tags.map((tag) => String(tag))
        : [],
      url: route.url,
      sections: getContentSections(route),
    }));

  return new Response(JSON.stringify({ items }), {
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}
