// 构建期列表插入：把 Markdown 中的 {% list ... /%} 占位符替换为静态卡片区。
// 两种条目插入：entries（排除 index.md 的文章）/ collections（只有 index.md 的合集）。
// 零客户端脚本、零网络、零真源写入；所有数据来自现有 content 目录派生接口。
import fs from 'node:fs';
import path from 'node:path';
import { CONTENT_DIR, PROJECT_ROOT, cardTitleWithHeroImage, contentEntries, contentCollections, getContentRoutes } from './content-routes.mjs';
import { contentCardClasses, toContentCard } from './content-card.mjs';
import {
  cardMarkupNodes,
  cardMediaNode,
  hasTitleBackground,
  isMediaTitle,
  parseCardTitle,
  withTitleBackground,
} from './card-markup.mjs';

export const LIST_NAMES = Object.freeze(['entries', 'collections']);

const DIRECTIVE_SOURCE = String.raw`{%\s*list\s+([^%]*?)\s*\/\s*%}`;
const ATTR_KEYS = new Set(['name', 'collection', 'limit']);
const SLOT_CLASS = 'kb-list-slot';

function directivePattern() {
  return new RegExp(DIRECTIVE_SOURCE, 'g');
}

function hasDirective(value) {
  return new RegExp(DIRECTIVE_SOURCE).test(String(value ?? ''));
}

function textNode(value) {
  return { type: 'text', value: String(value ?? '') };
}

function element(tagName, properties = {}, children = []) {
  return { type: 'element', tagName, properties, children };
}

function isElement(node, tagName) {
  return Boolean(node && node.type === 'element' && node.tagName === tagName);
}

export function isListSlot(node) {
  return isElement(node, 'div')
    && Array.isArray(node.properties?.className)
    && node.properties.className.includes(SLOT_CLASS);
}

function where(file, message) {
  const source = String(file?.path ?? file?.history?.[0] ?? '未知文件');
  return `列表占位符错误（${source}）：${message}`;
}

function normalizeCollection(value) {
  return String(value ?? '').replace(/^\/+|\/+$/g, '').replace(/\/{2,}/g, '/');
}

/**
 * 解析单个 {% list ... /%} 的内容体。
 * 只接受双引号属性；未知属性、重复属性、非法 limit、未知 collection 均抛错。
 * entries 省略 collection 时取当前合集；collections 省略时取全部合集。
 */
export function parseListDirective(raw, context = {}) {
  const body = String(raw ?? '').trim();
  const attrs = {};
  // Astro 的 Markdown 链会把直引号转成弯引号；两种写法都接受，但同一属性仍要求成对。
  const attrPattern = /([A-Za-z][\w-]*)\s*=\s*(["“])([^"“”]*)(["”])/g;
  let rest = body;

  for (const match of body.matchAll(attrPattern)) {
    const key = match[1];
    if (!ATTR_KEYS.has(key)) {
      throw new Error(`未知参数 "${key}"，仅支持 name/collection/limit`);
    }
    if (Object.hasOwn(attrs, key)) {
      throw new Error(`参数 "${key}" 重复`);
    }
    attrs[key] = match[3];
    rest = rest.replace(match[0], ' ');
  }

  if (rest.trim()) {
    throw new Error(`无法解析的参数片段：${rest.trim()}`);
  }

  const name = String(attrs.name ?? '').trim();
  if (!LIST_NAMES.includes(name)) {
    throw new Error(`未知 name "${name || '(空)'}"，仅支持 ${LIST_NAMES.join(' / ')}`);
  }

  let limit = null;
  if (attrs.limit !== undefined) {
    if (!/^[1-9]\d*$/.test(attrs.limit.trim())) {
      throw new Error('limit 必须是正整数，0、负数与非数字无效');
    }
    limit = Number(attrs.limit.trim());
  }

  const fallback = name === 'entries' ? (context.currentCollection ?? '') : '';
  const collection = normalizeCollection(attrs.collection ?? fallback);
  if (collection) {
    const routes = getContentRoutes();
    if (!routes.some((route) => route.kind === 'list' && route.url === `/${collection}/`)) {
      throw new Error(`未知 collection "${collection}"`);
    }
  }

  return { name, collection, limit };
}

export function renderCard(card) {
  const parsed = parseCardTitle(card.title);
  const hasText = parsed.hasText ?? Boolean(parsed.label);
  const hasSummary = Boolean(String(card.summary ?? '').trim());
  const useBackground = hasTitleBackground(parsed) && (hasText || hasSummary);
  const media = !useBackground && (isMediaTitle(parsed) || hasTitleBackground(parsed));
  const imageOnly = media && !hasSummary;
  const href = (useBackground && parsed.href) || (parsed.kind === 'linkedImage' ? parsed.href : card.href);
  const classes = (card.className || contentCardClasses({ kind: card.kind })).split(/\s+/).filter(Boolean);
  if (useBackground) classes.push('content-card--background');
  if (media) classes.push(href ? 'content-card--linked-image' : 'content-card--image');
  if (imageOnly) classes.push('content-card--image-only');
  const Tag = href ? 'a' : 'article';
  // 与 ContentCard.astro 的属性顺序保持一致，避免静态门禁因序列化顺序回归。
  const props = {};
  if (href) props.href = href;
  props.className = classes;
  if (!href) {
    props.role = 'button';
    props.tabIndex = 0;
  }
  props.ariaLabel = card.ariaLabel || parsed.label || parsed.alt || undefined;

  const summaryNode = card.summary
    ? element('p', { className: ['card-note'] }, cardMarkupNodes(card.summary))
    : null;
  const headChildren = useBackground
    ? [
      ...(hasText
        ? [element('h3', {}, cardMarkupNodes(parsed.label))]
        : [element('span', { className: ['visually-hidden'] }, [textNode(parsed.alt || '背景图片')])]),
      ...(summaryNode ? [summaryNode] : []),
    ]
    : (media
      ? [cardMediaNode(parsed)]
      : [element('h3', {}, cardMarkupNodes(parsed.label))]);
  if (card.badge) headChildren.push(element('span', { className: ['badge'] }, [textNode(card.badge)]));
  const headProps = useBackground
    ? withTitleBackground({ className: ['card-head', 'card-head--title-bg'] }, parsed)
    : { className: ['card-head'] };

  return element(Tag, props, [
    element('div', headProps, headChildren),
    ...(!useBackground && summaryNode ? [summaryNode] : []),
  ]);
}

function withLimit(items, limit) {
  return Number.isInteger(limit) && limit > 0 ? items.slice(0, limit) : items;
}

// 插入文章：当前合集及子目录下的条目页（排除 index.md），URL 字典序。
function entriesNodes({ collection, limit }) {
  const listRoute = getContentRoutes().find((route) => (
    route.kind === 'list' && route.url === `/${collection}/`
  ));
  const label = listRoute?.title ?? '文章';
  const items = withLimit(
    contentEntries(collection)
      .map((entry) => toContentCard({
        title: cardTitleWithHeroImage(entry),
        summary: entry.summary || '暂无摘要',
        footPrimary: String(entry.meta.published_at ?? ''),
        footSecondary: '',
        ariaLabel: `阅读正文：${entry.title}`,
        href: entry.url,
      }, 'article')),
    limit,
  );
  return cardGridNodes(`${label}列表`, items);
}

// 插入合集：只取 index.md 列表页（排除根首页），URL 字典序。
function collectionsNodes({ limit }) {
  const items = withLimit(
    contentCollections()
      .map((route) => toContentCard({
        title: cardTitleWithHeroImage(route),
        summary: route.summary || '暂无摘要',
        footPrimary: route.url,
        footSecondary: '',
        ariaLabel: `打开合集：${route.title}`,
        href: route.url,
      }, 'article')),
    limit,
  );
  return cardGridNodes('合集列表', items);
}

function cardGridNodes(label, cards) {
  return [element('section', { className: ['doc-card-grid'], ariaLabel: label }, cards.map((card) => (
    renderCard(card)
  )))];
}

function buildSlot(directive, context, file) {
  let children;
  if (directive.name === 'entries') children = entriesNodes(directive);
  else children = collectionsNodes(directive);

  const props = {
    className: [SLOT_CLASS],
    dataKbListSlot: directive.name,
    dataKbListLimit: directive.limit === null ? undefined : String(directive.limit),
  };
  if (directive.collection) props.dataKbListCollection = directive.collection;

  try {
    return element('div', props, children);
  } catch (error) {
    throw new Error(where(file, error.message));
  }
}

function splitTextValue(value, context, file) {
  const segments = [];
  let cursor = 0;
  for (const match of String(value).matchAll(directivePattern())) {
    if (match.index > cursor) segments.push({ text: value.slice(cursor, match.index) });
    let directive;
    try {
      directive = parseListDirective(match[1], context);
    } catch (error) {
      throw new Error(where(file, error.message));
    }
    segments.push({ node: buildSlot(directive, context, file) });
    cursor = match.index + match[0].length;
  }
  if (cursor < String(value).length) segments.push({ text: String(value).slice(cursor) });
  return segments;
}

function transformNodes(nodes, context, file) {
  const output = [];
  for (const node of nodes ?? []) {
    if (node?.type === 'text' && hasDirective(node.value)) {
      for (const segment of splitTextValue(node.value, context, file)) {
        output.push(segment.node ?? textNode(segment.text));
      }
      continue;
    }

    if (isElement(node, 'p') && node.children.length && node.children.every((child) => child?.type === 'text')) {
      const value = node.children.map((child) => child.value).join('');
      if (hasDirective(value)) {
        for (const segment of splitTextValue(value, context, file)) {
          output.push(segment.node ?? element('p', {}, [textNode(segment.text)]));
        }
        continue;
      }
    }

    if (Array.isArray(node?.children)) node.children = transformNodes(node.children, context, file);
    output.push(node);
  }
  return output;
}

function contextFromFile(file) {
  const raw = String(file?.path ?? file?.history?.[0] ?? '');
  const candidates = [
    path.isAbsolute(raw) ? raw : path.resolve(PROJECT_ROOT, raw),
    path.isAbsolute(raw) ? raw : path.resolve(CONTENT_DIR, raw),
  ];
  const target = candidates.find((candidate) => {
    const relative = path.relative(CONTENT_DIR, candidate).split(path.sep).join('/');
    return relative && !relative.startsWith('..') && fs.existsSync(candidate);
  }) ?? candidates[0];

  const relative = path.relative(CONTENT_DIR, target).split(path.sep).join('/');
  const parts = relative.replace(/\.md$/, '').split('/').filter(Boolean);
  const isIndex = parts.at(-1) === 'index';
  const currentCollection = (isIndex ? parts.slice(0, -1) : parts.slice(0, -1)).join('/');
  return { currentCollection, sourcePath: relative };
}

export default function rehypeListInsert() {
  return (tree, file) => {
    if (!tree || tree.type !== 'root' || !Array.isArray(tree.children)) return;
    let context;
    try {
      context = contextFromFile(file);
    } catch (error) {
      throw new Error(where(file, error.message));
    }
    tree.children = transformNodes(tree.children, context, file);
  };
}
