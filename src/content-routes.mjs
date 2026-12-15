// content 目录路由映射：目录即合集，index.md 是合集列表页，其他 md 是条目页。
// URL 严格跟随目录层级；零网络、零写回、零客户端脚本。
import fs from 'node:fs';
import path from 'node:path';
import { PROJECT_ROOT, CONTENT_DIR } from './project-root.mjs';
import { parseCardTitle } from './card-markup.mjs';

export { PROJECT_ROOT, CONTENT_DIR };

function scalar(value) {
  const trimmed = String(value).trim();
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    return trimmed.slice(1, -1).split(',').map((item) => scalar(item)).filter(Boolean);
  }
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

export function parseContentFrontMatter(raw) {
  const text = String(raw ?? '');
  const match = text.match(/^---\s*\n([\s\S]*?)\n---\s*\n/);
  if (!match) return { meta: {}, body: text };
  const meta = {};
  let currentList = null;
  for (const sourceLine of match[1].split('\n')) {
    const line = sourceLine.replace(/\s+$/, '');
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (trimmed.startsWith('- ') && currentList) {
      meta[currentList].push(scalar(trimmed.slice(2)));
      continue;
    }
    currentList = null;
    const colon = trimmed.indexOf(':');
    if (colon < 0) throw new Error(`内容 front matter 行缺少冒号：${trimmed}`);
    const key = trimmed.slice(0, colon).trim();
    const rawValue = trimmed.slice(colon + 1).trim();
    if (rawValue === '') {
      currentList = key;
      meta[key] = [];
      continue;
    }
    meta[key] = scalar(rawValue);
  }
  return { meta, body: text.slice(match[0].length) };
}

function humanizeSegment(segment) {
  return String(segment ?? '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || '未命名';
}

// 正文 H1 是首卡标题的真源；frontmatter title 只在无 H1 时兜底。
export function firstBodyHeading(body) {
  for (const line of String(body ?? '').split(/\r?\n/)) {
    const match = line.match(/^\s*#\s+(.+?)\s*#*\s*$/);
    if (match) return match[1].trim();
  }
  return '';
}

// Markdown 转单行纯文本：用于把首卡导语喂给 description 与知识库摘要。
function plainText(markdown) {
  return String(markdown ?? '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/!\(([^)]*)\)/g, '')
    // 竖线按钮（如办理入口）是交互元素，整段剔除，不进 description/知识库摘要。
    .replace(/\|\s*\[([^\]]+)\]\([^)]*\)\s*\|/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/(\*\*|__|`)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// H1 首卡内容：标题取 H1 纯文本，导语取 H1 之后到首个标题/列表宏之前的段落。
// 有 H1 时页面 title/description 与知识库摘要统一用这里，保证与可见首卡一致；
// 无 H1 时调用方回退 frontmatter。
export function heroCardContent(body) {
  const lines = String(body ?? '').split(/\r?\n/);
  let h1Index = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (/^\s*#\s+/.test(lines[i])) { h1Index = i; break; }
  }
  if (h1Index < 0) return { heading: '', intro: '' };
  const heading = parseCardTitle(lines[h1Index]).label || '';
  const introLines = [];
  for (let i = h1Index + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\s*#{1,6}\s+/.test(line) || /^\s*\{%/.test(line)) break;
    // 分割线以下的正文不在首卡背景上层，也不进入 description/知识库摘要。
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) break;
    introLines.push(line);
  }
  return { heading, intro: plainText(introLines.join('\n')) };
}

export function contentFiles(dir = CONTENT_DIR, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir).sort()) {
    if (name.startsWith('.') || name.startsWith('_')) continue;
    const full = path.join(dir, name);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) contentFiles(full, out);
    else if (name.endsWith('.md')) out.push(full);
  }
  return out;
}

function routeUrl(segments) {
  return segments.length ? `/${segments.join('/')}/` : '/';
}

function routeForFile(file) {
  const relative = path.relative(CONTENT_DIR, file).split(path.sep).join('/');
  const withoutExt = relative.replace(/\.md$/, '');
  const parts = withoutExt.split('/');
  const isIndex = parts[parts.length - 1] === 'index';
  const urlSegments = isIndex ? parts.slice(0, -1) : parts;
  const { meta, body } = parseContentFrontMatter(fs.readFileSync(file, 'utf8'));
  const headingSource = firstBodyHeading(body);
  const hero = headingSource ? parseCardTitle(headingSource) : null;
  const card = heroCardContent(body);
  const collectionSegments = isIndex ? urlSegments : parts.slice(0, -1);
  return {
    file,
    relativePath: relative,
    url: routeUrl(urlSegments),
    slug: urlSegments.join('/'),
    kind: isIndex ? 'list' : (meta.kind === 'list' ? 'list' : 'entry'),
    collection: collectionSegments.join('/'),
    title: card.heading || hero?.label || String(meta.title ?? '').trim() || humanizeSegment(parts[parts.length - 1]),
    hero,
    summary: card.intro || String(meta.summary ?? '').trim(),
    meta,
    breadcrumbItems: [],
  };
}

function breadcrumbItemsFor(route, routes) {
  const segments = route.slug ? route.slug.split('/') : [];
  const items = [];
  let prefix = '';
  for (const segment of segments) {
    prefix = prefix ? `${prefix}/${segment}` : segment;
    const listRoute = routes.find((candidate) => candidate.url === `/${prefix}/` && candidate.kind === 'list');
    const isCurrent = prefix === route.slug;
    const label = isCurrent ? route.title : (listRoute?.title ?? humanizeSegment(segment));
    items.push(isCurrent
      ? { label }
      : { label, href: `/${prefix}/` });
  }
  return items;
}

export function getContentRoutes() {
  const routes = contentFiles().map(routeForFile);
  for (const route of routes) route.breadcrumbItems = breadcrumbItemsFor(route, routes);
  return routes.sort((a, b) => a.url.localeCompare(b.url));
}

export function getContentRoute(url) {
  const normalized = url === '/' ? '/' : `/${String(url).replace(/^\/+|\/+$/g, '')}/`;
  const route = getContentRoutes().find((candidate) => candidate.url === normalized);
  if (!route) throw new Error(`找不到内容路由：${normalized}`);
  return route;
}

// 插入文章：只取条目页（kind==='entry'，天然排除 index.md），范围是当前合集及其子目录。
export function contentEntries(collection = '') {
  return getContentRoutes().filter((route) => (
    route.kind === 'entry' && (
      !collection || route.collection === collection || route.collection.startsWith(`${collection}/`)
    )
  ));
}

// 插入合集：只取 index.md 列表页（kind==='list'），默认取全部合集并排除根首页。
export function contentCollections(collection = '') {
  return getContentRoutes().filter((route) => (
    route.kind === 'list' && route.url !== '/' && (
      !collection || route.collection === collection || route.collection.startsWith(`${collection}/`)
    )
  ));
}

// 列表卡需要沿用正文 H1 的背景图；route.title 已清洗为纯文字，这里补回图片标记。
export function cardTitleWithHeroImage(route) {
  const src = route.hero?.background?.src;
  if (!src) return route.title;
  const alt = route.hero.background.alt || '';
  return `${route.title} ![${alt}](${src})`;
}

export function listItemsForRoute(route) {
  if (route.url === '/') {
    return contentCollections().map((collection) => ({
      kind: 'collection',
      title: cardTitleWithHeroImage(collection),
      summary: collection.summary || '暂无摘要',
      href: collection.url,
    }));
  }

  return contentEntries(route.collection).map((entry) => ({
    kind: 'article',
    title: cardTitleWithHeroImage(entry),
    summary: entry.summary || '暂无摘要',
    footPrimary: String(entry.meta.published_at ?? ''),
    footSecondary: '',
    ariaLabel: `阅读正文：${entry.title}`,
    href: entry.url,
  }));
}
