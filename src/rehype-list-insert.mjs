// 构建期列表插入：把 Markdown 中的 {% lists /%} / {% pages /%} 占位符替换为静态对话气泡。
// lists：当前目录直接下级目录 index.md；pages：当前目录非 index.md。
// 零客户端脚本、零网络、零真源写入；所有数据来自现有 content 目录派生接口。
import fs from 'node:fs';
import path from 'node:path';
import { CONTENT_DIR, PROJECT_ROOT, cardTitleWithHeroImage, contentEntries, contentCollections, getContentRoutes } from './content-routes.mjs';
import { toContentCard } from './content-card.mjs';
import { cardMarkupNodes, parseCardTitle } from './card-markup.mjs';

export const LIST_NAMES = Object.freeze(['lists', 'pages']);

const DIRECTIVE_SOURCE = String.raw`{%\s*(lists|pages)\s*\/\s*%}`;
const SLOT_CLASS = 'kb-list-slot';

// 插入条目按对话语义拆开：标题进右侧用户气泡，简介进左侧助手气泡。
const USER_BUBBLE_CLASSES = [
  'kb-chat-bubble', 'kb-chat-bubble-user', 'kb-thread-bubble', 'kb-thread-bubble-user',
  'kb-list-title-bubble',
];
const ASSISTANT_BUBBLE_CLASSES = [
  'kb-chat-bubble', 'kb-chat-bubble-assistant', 'kb-thread-bubble', 'kb-thread-bubble-assistant',
  'kb-list-summary-bubble',
];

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
 * 解析单个 {% lists /%} 或 {% pages /%} 插槽名。
 * lists 只取当前目录直接下级目录 index.md；pages 只取当前目录非 index.md，均不递归。
 */
export function parseListDirective(raw, context = {}) {
  const name = String(raw ?? '').trim();
  if (!LIST_NAMES.includes(name)) {
    throw new Error(`未知插槽 "${name || '(空)'}"，仅支持 ${LIST_NAMES.join(' / ')}`);
  }

  const collection = normalizeCollection(context.currentCollection ?? '');
  if (collection) {
    const routes = getContentRoutes();
    if (!routes.some((route) => route.kind === 'list' && route.url === `/${collection}/`)) {
      throw new Error(`未知 collection "${collection}"`);
    }
  }

  return { name, collection, limit: null };
}

// 插入条目标题层级：lists 与 pages 统一 h2；标题只做用户气泡，不再做整卡链接。
export function renderCard(card, headingTag = 'h2') {
  const parsed = parseCardTitle(card.title);
  const titleText = parsed.label || parsed.alt || card.title || '未命名条目';
  const href = String(card.href || '').trim();
  const summarySource = String(card.summary || '').trim() || '暂无摘要';

  const titleBubble = element('div', { className: USER_BUBBLE_CLASSES }, [
    element(headingTag, {}, cardMarkupNodes(titleText)),
  ]);
  const titleRow = element('div', {
    className: ['kb-chat-row', 'kb-chat-row-user', 'kb-thread-row', 'kb-list-chat-row', 'kb-list-chat-row-title'],
  }, [titleBubble]);

  const summaryChildren = [
    element('p', { className: ['card-note', 'kb-card-note', 'kb-list-summary'] }, cardMarkupNodes(summarySource)),
    href
      ? element('p', { className: ['kb-list-source'] }, [
        element('a', {
          href,
          className: ['kb-list-source-link'],
          ariaLabel: `查看原文：${titleText}`,
        }, [textNode('查看原文')]),
      ])
      : null,
  ].filter(Boolean);
  const summaryBubble = element('div', { className: ASSISTANT_BUBBLE_CLASSES }, summaryChildren);
  const summaryRow = element('div', {
    className: ['kb-chat-row', 'kb-chat-row-assistant', 'kb-thread-row', 'kb-list-chat-row', 'kb-list-chat-row-summary'],
  }, [summaryBubble]);

  return [titleRow, summaryRow];
}

// 插入页面：当前目录下的非 index.md 条目页，不遍历子目录，URL 字典序。
function pagesNodes({ collection }) {
  const listRoute = getContentRoutes().find((route) => (
    route.kind === 'list' && route.url === `/${collection}/`
  ));
  const label = listRoute?.title ?? '文章';
  const items = contentEntries(collection)
    .map((entry) => toContentCard({
      title: cardTitleWithHeroImage(entry),
      summary: entry.summary || '暂无摘要',
      footPrimary: String(entry.meta.published_at ?? ''),
      footSecondary: '',
      ariaLabel: `阅读正文：${entry.title}`,
      href: entry.url,
    }, 'article'));
  return cardGridNodes(`${label}列表`, items);
}

// 插入合集：只取当前目录直接下级目录的 index.md，不递归，URL 字典序。
function listsNodes({ collection }) {
  const items = contentCollections(collection)
    .map((route) => toContentCard({
      title: cardTitleWithHeroImage(route),
      summary: route.summary || '暂无摘要',
      footPrimary: route.url,
      footSecondary: '',
      ariaLabel: `打开合集：${route.title}`,
      href: route.url,
    }, 'article'));
  return cardGridNodes('合集列表', items);
}

function cardGridNodes(label, cards) {
  return [element('div', {
    className: ['kb-list-chat-thread'],
    ariaLabel: label,
  }, cards.flatMap((card) => renderCard(card)))];
}

function buildSlot(directive, context, file) {
  const children = directive.name === 'pages'
    ? pagesNodes(directive)
    : listsNodes(directive);

  const props = {
    className: [SLOT_CLASS, 'kb-list-slot'],
    dataKbListSlot: directive.name,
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
