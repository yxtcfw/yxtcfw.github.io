// 构建期把 Markdown 列表插槽展开为正常 Markdown 条目。
// 前端气泡由 rehype-list-insert.mjs 渲染；这里只服务复制/导出/AI 上下文，
// 保证导出的文章不再残留 {% lists /%} / {% pages /%} 占位符。
// 本模块只在 Astro frontmatter（Node 侧）使用，不进入浏览器脚本。
import { cardTitleWithHeroImage, contentCollections, contentEntries } from './content-routes.mjs';
import { parseCardTitle } from './card-markup.mjs';
import { sanitizeContextText } from './context-markdown.mjs';

const DIRECTIVE_PATTERN = /{%\s*(lists|pages)\s*\/\s*%}/g;

function safeText(value) {
  return sanitizeContextText(value);
}

function markdownEntry(route) {
  const parsed = parseCardTitle(cardTitleWithHeroImage(route));
  const title = safeText(parsed.label || parsed.alt || route?.title || '未命名条目');
  const summary = safeText(route?.summary || '暂无摘要');
  const href = safeText(route?.url || '');
  const lines = [`# ${title}`, '', summary];
  if (href) lines.push('', `查看全文：[${title}](${href})`);
  return lines.join('\n');
}

function entriesForDirective(name, route) {
  const collection = String(route?.collection ?? '').replace(/\/+$/, '');
  return name === 'pages' ? contentEntries(collection) : contentCollections(collection);
}

// 返回展开后的正文：插槽位置直接替换为对应条目的真实标题、摘要与原文链接。
export function expandListSlotsInMarkdown(route, markdown) {
  const source = String(markdown ?? '');
  return source.replace(DIRECTIVE_PATTERN, (match, name) => {
    const entries = entriesForDirective(name, route);
    if (!entries.length) return '暂无条目。';
    return entries.map(markdownEntry).join('\n\n');
  });
}

// 用展开后的正文覆盖 route.rawBody，供 buildPageContext 生成同一篇文章。
export function routeWithExpandedListSlots(route) {
  if (!route) return route;
  return {
    ...route,
    rawBody: expandListSlotsInMarkdown(route, route.rawBody),
  };
}
