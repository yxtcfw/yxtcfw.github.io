// 统一站点内容路由映射：content/ 是唯一内容根，目录层级即 URL。
// index.md 是目录首页，其他 md 是内容页；文件夹中的 site.config.json 只提供配置，不生成页面。
import fs from 'node:fs';
import path from 'node:path';
import { PROJECT_ROOT, CONTENT_DIR, CONTENT_ROOT } from './project-root.mjs';
import { parseCardTitle } from './card-markup.mjs';

export { PROJECT_ROOT, CONTENT_DIR, CONTENT_ROOT };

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

// 对话卡预选条目：只从 front matter 的 chatPresets 读取，构建期静态渲染，不进入任何搜索索引。
// 每条格式为「显示文案|站内链接|补充说明」，兼容全角竖线；链接必须以 / 开头。
export function parseChatPresets(meta = {}) {
  const raw = Array.isArray(meta.chatPresets) ? meta.chatPresets : [];
  return raw
    .map((item) => String(item ?? '').replace(/｜/g, '|').split('|'))
    .map(([label, href, note = '']) => ({
      label: String(label ?? '').trim(),
      href: String(href ?? '').trim(),
      note: String(note ?? '').trim(),
    }))
    .filter((item) => item.label && item.href.startsWith('/'));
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

// 正文 H1 只用于首卡渲染与卡片背景；页面标题、摘要统一来自 frontmatter。
export function firstBodyHeading(body) {
  for (const line of String(body ?? '').split(/\r?\n/)) {
    const match = line.match(/^\s*#\s+(.+?)\s*#*\s*$/);
    if (match) return match[1].trim();
  }
  return '';
}

export function contentFiles(dir = CONTENT_DIR, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir).sort()) {
    if (name.startsWith('.') || name.startsWith('_')) continue;
    if (name === 'site.config.json') continue;
    if (name.toLowerCase() === 'readme.md') continue;
    const full = path.join(dir, name);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) {
      contentFiles(full, out);
    } else if (name.endsWith('.md')) {
      out.push(full);
    }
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
  const collectionSegments = isIndex ? urlSegments : parts.slice(0, -1);
  return {
    file,
    relativePath: relative,
    contentRel: relative.replace(/\.md$/, ''),
    url: routeUrl(urlSegments),
    slug: urlSegments.join('/'),
    kind: isIndex ? 'list' : (meta.kind === 'list' ? 'list' : 'entry'),
    collection: collectionSegments.join('/'),
    title: String(meta.title ?? '').trim() || humanizeSegment(parts[parts.length - 1]),
    hero,
    summary: String(meta.summary ?? '').trim(),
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
    items.push(isCurrent ? { label } : { label, href: `/${prefix}/` });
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

function isDirectChildCollection(collection, parent) {
  const value = String(collection ?? '');
  const prefix = String(parent ?? '').replace(/\/+$/, '');
  if (!prefix) return value !== '' && !value.includes('/');
  return value.startsWith(`${prefix}/`) && !value.slice(prefix.length + 1).includes('/');
}

// pages 插槽：当前目录下的非 index.md，不进入子目录。
export function contentEntries(collection = '') {
  const parent = String(collection ?? '').replace(/\/+$/, '');
  return getContentRoutes().filter((route) => (
    route.kind === 'entry' && route.collection === parent
  ));
}

// lists 插槽：当前目录的直接下级目录 index.md，不递归更深层级。
export function contentCollections(collection = '') {
  const parent = String(collection ?? '').replace(/\/+$/, '');
  return getContentRoutes().filter((route) => (
    path.posix.basename(route.relativePath) === 'index.md' &&
    route.url !== '/' &&
    isDirectChildCollection(route.collection, parent)
  ));
}

export function cardTitleWithHeroImage(route) {
  const src = route.hero?.background?.src;
  if (!src) return route.title;
  const alt = route.hero.background.alt || '';
  return `${route.title} |![${alt}](${src})|`;
}
