// 文章正文构建期分组：H1/H2/H3 是平级卡片层级，只决定卡片尺寸，均可以有 0/1/多个。
// 不生成目录；对话卡由 ContentRoute 固定为页面首卡，与此处网格无关。
// 纯 hast 变换，零客户端脚本、零网络、零真源写入。
import path from 'node:path';
import { contentCardClasses } from './content-card.mjs';
import { CONTENT_DIR, PROJECT_ROOT } from './content-routes.mjs';
import {
  cardMarkupNodes,
  cardMediaNode,
  extractCardBackground,
  hasTitleBackground,
  isBackgroundMarkerNode,
  isMediaTitle,
  nodeTextValue,
  parseCardTitleNode,
  titleBackgroundContentNode,
  titleBackgroundImageNode,
  transformCardMarkup,
  withTitleBackground,
} from './card-markup.mjs';

function isElement(node, tagName) {
  return Boolean(node && node.type === 'element' && node.tagName === tagName);
}

function textNode(value) {
  return { type: 'text', value: String(value ?? '') };
}

function element(tagName, properties = {}, children = []) {
  return { type: 'element', tagName, properties, children };
}

function splitAtDivider(nodes = []) {
  const index = nodes.findIndex((node) => isElement(node, 'hr'));
  if (index < 0) return { before: [...nodes], after: [] };
  return { before: nodes.slice(0, index), after: nodes.slice(index) };
}

function transformNodes(nodes = []) {
  return nodes.flatMap((node) => transformCardMarkup([node]));
}

function finalizeNodes(nodes = []) {
  return nodes.filter((node) => {
    if (!node || typeof node !== 'object') return true;
    if (isBackgroundMarkerNode(node)) return false;
    if (Array.isArray(node.children)) node.children = finalizeNodes(node.children);
    return true;
  });
}

function hasRenderableContent(nodes = [], exclude = null) {
  return (nodes ?? []).some((node) => {
    if (!node || node === exclude) return false;
    if (node.type === 'text') return Boolean(String(node.value ?? '').trim());
    if (isElement(node, 'hr')) return false;
    if (Array.isArray(node.children)) return hasRenderableContent(node.children);
    return true;
  });
}

function shouldUseTitleBackground(parsed, nodes = [], heading = null) {
  if (!hasTitleBackground(parsed)) return false;
  if (parsed.hasText !== false) return true;
  const body = (nodes ?? []).filter((node) => node !== heading);
  return hasRenderableContent(splitAtDivider(body).before);
}

function backgroundWrapper(parsed, className, children = []) {
  const classes = Array.isArray(className) ? className : [className];
  return element('div', withTitleBackground({ className: [...classes, 'kb-title-bg', 'kb-no-arrow'] }, parsed), [
    titleBackgroundImageNode(parsed),
    titleBackgroundContentNode(children),
  ].filter(Boolean));
}

function titleLabel(parsed, node) {
  return parsed?.label || nodeTextValue(node).trim();
}

export function nodeText(node) {
  return nodeTextValue(node);
}

export function articleSlug(text) {
  const base = String(text ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s\u00a0]+/g, '-')
    .replace(/[，。！？、：；（）()【】\[\]“”"‘’'《》<>·—…,!?:;]+/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base || 'section';
}

export function uniqueSlug(text, seen) {
  const base = articleSlug(text);
  let slug = base;
  let index = 2;
  while (seen.has(slug)) {
    slug = `${base}-${index}`;
    index += 1;
  }
  seen.add(slug);
  return slug;
}

function hasTag(nodes, tagName) {
  return (nodes ?? []).some((node) => {
    if (!node || typeof node !== 'object') return false;
    if (isElement(node, tagName)) return true;
    return Array.isArray(node.children) && hasTag(node.children, tagName);
  });
}

export function articleSectionVariant(children = []) {
  if (hasTag(children, 'table')) return 'table';
  if (hasTag(children, 'ol') || hasTag(children, 'ul')) return 'list';
  return 'prose';
}

// 标题自身是链接时，把链接提升为整卡覆盖层；标题内不再保留 <a>，避免嵌套链接。
function unwrapHeadingLinks(node) {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(unwrapHeadingLinks);
  if (isElement(node, 'a')) return unwrapHeadingLinks(node.children ?? []);
  if (Array.isArray(node.children)) return [{ ...node, children: unwrapHeadingLinks(node.children) }];
  return [node];
}

function overlayLink(href, label) {
  return element('a', {
    href,
    className: ['article-card__overlay', 'kb-overlay'],
    ariaLabel: label || '打开卡片',
  }, []);
}

function withOverlay(card, href = '', label = '') {
  if (!href) return card;
  const className = card.properties?.className;
  if (Array.isArray(className)) className.push(`${className[0]}--linked`, 'kb-linked');
  card.children.unshift(overlayLink(href, label));
  return card;
}

function headingSourceNodes(heading, parsed, transform = false, useBackground = false) {
  if (!heading) return [];
  if (hasTitleBackground(parsed)) {
    if (!useBackground) return [cardMediaNode(parsed, heading.properties?.id || '')];
    if (!parsed.hasText) return [];
    const cleanHeading = { ...heading, children: [textNode(parsed.label)] };
    return transform ? transformCardMarkup([cleanHeading]) : [cleanHeading];
  }
  if (isMediaTitle(parsed)) {
    return [cardMediaNode(parsed, heading.properties?.id || '')];
  }
  const nodes = parsed.kind === 'link' ? unwrapHeadingLinks(heading) : [heading];
  return transform ? transformCardMarkup(nodes) : nodes;
}

export function buildArticleSectionCard({ children = [], index = 0, label = '', variant = 'prose', heading = null } = {}) {
  const extracted = extractCardBackground(children, parseCardTitleNode(heading), heading);
  const parsed = extracted.parsed;
  const effectiveChildren = extracted.nodes;
  const useBackground = shouldUseTitleBackground(parsed, effectiveChildren, heading);
  const hasMedia = !useBackground && (isMediaTitle(parsed) || hasTitleBackground(parsed));
  const variantName = useBackground ? 'background' : (hasMedia ? 'image' : variant);
  const className = ['article-section-card', `article-section-card--${variantName}`, 'kb-section-card', 'kb-link-arrow'];
  if (hasMedia) className.push('kb-media-flush');
  if (hasMedia && !hasRenderableContent(effectiveChildren, heading)) className.push('article-section-card--image-only', 'kb-image-only');
  const { before, after } = useBackground ? splitAtDivider(effectiveChildren) : { before: effectiveChildren, after: [] };
  const sourceChildren = before.flatMap((child) => (
    child === heading ? headingSourceNodes(child, parsed, true, useBackground) : transformCardMarkup([child])
  ));
  const afterChildren = useBackground ? transformNodes(after) : [];
  const body = useBackground
    ? [backgroundWrapper(parsed, 'article-section-card__title-bg', sourceChildren), ...afterChildren]
    : sourceChildren;
  const card = element('section', { className }, body);
  return withOverlay(card, parsed.href, parsed.label || label);
}

export function buildArticleSubcard({ children = [], index = 0, title = '', variant = 'prose', heading = null } = {}) {
  const extracted = extractCardBackground(children, parseCardTitleNode(heading), heading);
  const parsed = extracted.parsed;
  const effectiveChildren = extracted.nodes;
  const useBackground = shouldUseTitleBackground(parsed, effectiveChildren, heading);
  const hasMedia = !useBackground && (isMediaTitle(parsed) || hasTitleBackground(parsed));
  const variantName = useBackground ? 'background' : (hasMedia ? 'image' : variant);
  const className = ['article-subcard', `article-subcard--${variantName}`, 'kb-subcard', 'kb-link-arrow'];
  if (hasMedia) className.push('kb-media-flush');
  if (hasMedia && !hasRenderableContent(effectiveChildren, heading)) className.push('article-subcard--image-only', 'kb-image-only');
  const { before, after } = useBackground ? splitAtDivider(effectiveChildren) : { before: effectiveChildren, after: [] };
  const sourceChildren = before.flatMap((child) => (
    child === heading ? headingSourceNodes(child, parsed, true, useBackground) : transformCardMarkup([child])
  ));
  const afterChildren = useBackground ? transformNodes(after) : [];
  const body = useBackground
    ? [backgroundWrapper(parsed, 'article-subcard__title-bg', sourceChildren), ...afterChildren]
    : sourceChildren;
  const card = element('section', { className }, body);
  return withOverlay(card, parsed.href, parsed.label || title);
}

// 带链接的 H3 与列表插入卡共用同一四行卡模板，保证样式与布局一致。
export function buildLinkedArticleCard({ href = '', title = '', summary = '', id = '' } = {}) {
  return element('a', {
    href,
    className: [...contentCardClasses({ kind: 'article' }).split(' '), 'kb-linked'],
    ariaLabel: `打开：${title}`,
  }, [
    element('div', { className: ['card-head', 'kb-card-head'] }, [
      element('h3', id ? { id } : {}, [textNode(title)]),
    ]),
    element('p', { className: ['card-note', 'kb-card-note'] }, [textNode(summary)]),
  ]);
}

export function buildImageArticleCard({ href = '', src = '', alt = '', id = '', summaryNodes = [] } = {}) {
  const base = contentCardClasses({ kind: 'article' }).split(' ');
  const imageOnly = !hasRenderableContent(summaryNodes);
  const className = [
    ...base,
    href ? 'content-card--linked-image' : 'content-card--image',
    href && 'kb-linked',
    'kb-media-flush',
    imageOnly && 'content-card--image-only',
    imageOnly && 'kb-image-only',
  ].filter(Boolean);
  const props = href
    ? { href, className, ariaLabel: `打开图片：${alt || src}` }
    : { className, role: 'button', tabIndex: 0, ariaLabel: alt || src };
  return element(href ? 'a' : 'section', props, [
    cardMediaNode({ kind: 'image', src, alt }, id),
    ...(imageOnly ? [] : [element('p', { className: ['card-note', 'kb-card-note'] }, summaryNodes)]),
  ]);
}

export function buildTitleBackgroundArticleCard({ parsed = null, heading = null, nodes = [], id = '' } = {}) {
  const extracted = extractCardBackground(nodes, parsed, heading);
  parsed = extracted.parsed;
  nodes = extracted.nodes;
  if (!hasTitleBackground(parsed)) return [];
  const base = contentCardClasses({ kind: 'article' }).split(' ');
  const href = parsed.href || '';
  const className = [...base, 'content-card--background'];
  if (href) className.push('content-card--linked', 'kb-linked');
  const props = href
    ? { href, className, ariaLabel: `打开：${parsed.label || parsed.alt || '背景图片'}` }
    : { className };
  if (!href && parsed.hasText && id) props.ariaLabelledBy = id;
  if (!href && !parsed.hasText) {
    props.role = 'img';
    props.ariaLabel = parsed.alt || '背景图片';
  }
  const { before, after } = splitAtDivider(nodes);
  const headingNodes = parsed.hasText
    ? [element('h3', id ? { id } : {}, [textNode(parsed.label)])]
    : (id ? [element('span', { id, className: ['visually-hidden', 'sr-only'] }, [textNode(parsed.alt || '背景图片')])] : []);
  const wrapperChildren = [...headingNodes, ...transformNodes(before)];
  const afterChildren = transformNodes(after);
  return element(href ? 'a' : 'section', props, [
    backgroundWrapper(parsed, 'content-card__title-bg', wrapperChildren),
    ...afterChildren,
  ]);
}

function isListSlot(node) {
  return isElement(node, 'div')
    && Array.isArray(node.properties?.className)
    && node.properties.className.includes('kb-list-slot');
}

function sourceFileContext(file) {
  const raw = String(file?.path ?? file?.history?.[0] ?? '');
  if (!raw) return null;
  const candidates = path.isAbsolute(raw)
    ? [raw]
    : [path.resolve(PROJECT_ROOT, raw), path.resolve(CONTENT_DIR, raw)];
  const target = candidates.find((candidate) => {
    const relative = path.relative(CONTENT_DIR, candidate).split(path.sep).join('/');
    return relative && !relative.startsWith('..') && !path.isAbsolute(relative);
  }) ?? candidates[0];
  const relative = path.relative(CONTENT_DIR, target).split(path.sep).join('/');
  return {
    isList: path.posix.basename(relative) === 'index.md',
    isRoot: relative === 'index.md',
  };
}

// H1 大卡：与 H2/H3 平级进入同一网格；id 用唯一 slug，避免多 H1 冲突。
export function buildHeroCard({ heading, introNodes = [], context = {} } = {}) {
  if (!heading) return [];

  const extracted = extractCardBackground(introNodes, parseCardTitleNode(heading), heading);
  const parsed = extracted.parsed;
  introNodes = extracted.nodes;
  const useBackground = shouldUseTitleBackground(parsed, introNodes, heading);
  const isList = context.isList !== false;
  const media = !useBackground && (isMediaTitle(parsed) || hasTitleBackground(parsed));
  const prefix = isList ? 'doc-hero' : 'article-hero-card';
  let properties = {
    className: [
      prefix,
      'kb-hero',
      'kb-link-arrow',
      context.isRoot && 'portal-hero',
      context.isRoot && 'kb-portal-hero',
      media && `${prefix}--media`,
    ].filter(Boolean),
  };
  if (useBackground) properties = withTitleBackground(properties, parsed, `${prefix}--background`);
  const headingId = context.headingId || 'article-title';
  if (parsed.hasText) properties.ariaLabelledBy = headingId;
  if (useBackground && !parsed.hasText) properties.ariaLabel = parsed.alt || '背景图片';

  const heroNodes = [];
  if (media) {
    const img = element('img', {
      className: [`${prefix}__media`],
      src: parsed.src,
      alt: parsed.alt || parsed.label || '',
    });
    if (parsed.kind === 'linkedImage') {
      heroNodes.push(element('a', {
        className: [`${prefix}__media-link`, 'kb-no-arrow'],
        href: parsed.href,
      }, [img]));
    } else {
      heroNodes.push(img);
    }
  } else if (parsed.hasText) {
    const headingChildren = useBackground || parsed.kind === 'link'
      ? [textNode(parsed.label)]
      : (heading.children?.length ? heading.children : [textNode(parsed.label)]);
    heroNodes.push(element('h1', { id: headingId }, headingChildren));
  }

  if (!useBackground) return [element('section', properties, [...heroNodes, ...introNodes])];

  const { before, after } = splitAtDivider(introNodes);
  return [element('section', properties, [
    backgroundWrapper(parsed, `${prefix}__title-bg`, [...heroNodes, ...before]),
    ...after,
  ])];
}

export default function rehypeArticleSections() {
  return (tree, file) => {
    if (!tree || tree.type !== 'root' || !Array.isArray(tree.children)) return;

    const children = transformCardMarkup([...tree.children]);
    const context = sourceFileContext(file);

    // H1/H2/H3 与列表插槽统一作为平级卡片事件，保持文档顺序。
    const events = [];
    children.forEach((node, index) => {
      if (isElement(node, 'h1') || isElement(node, 'h2') || isElement(node, 'h3')) {
        events.push({ type: node.tagName, index, node });
      } else if (isListSlot(node)) {
        events.push({ type: 'slot', index, node });
      }
    });

    if (events.length === 0) {
      tree.children = finalizeNodes(children);
      return;
    }

    const seen = new Set();
    const gridCards = [];
    const introNodes = [];
    let cursor = 0;

    for (let i = 0; i < events.length; i += 1) {
      const event = events[i];
      introNodes.push(...children.slice(cursor, event.index));
      cursor = event.index + 1;

      if (event.type === 'slot') {
        gridCards.push(event.node);
        continue;
      }

      const nextIndex = events[i + 1]?.index ?? children.length;
      const bodyNodes = children.slice(cursor, nextIndex);
      cursor = nextIndex;

      const heading = event.node;
      const parsed = parseCardTitleNode(heading);
      const title = titleLabel(parsed, heading);
      const id = uniqueSlug(title, seen);
      heading.properties = { ...(heading.properties ?? {}), id };

      if (event.type === 'h1') {
        gridCards.push(...buildHeroCard({
          heading,
          introNodes: bodyNodes,
          context: { ...context, headingId: id },
        }));
        continue;
      }

      if (event.type === 'h2') {
        gridCards.push(buildArticleSectionCard({
          children: [heading, ...bodyNodes],
          index: seen.size,
          label: title,
          title,
          variant: articleSectionVariant(bodyNodes),
          heading,
        }));
        continue;
      }

      // H3 小卡：保留链接卡、图片卡、背景卡与 prose 卡四类变体。
      const extracted = extractCardBackground(bodyNodes, parsed, heading);
      const nodes = extracted.nodes;
      const effectiveParsed = extracted.parsed;
      const summaryText = nodes.map(nodeText).join('').trim();

      if (shouldUseTitleBackground(effectiveParsed, nodes, heading)) {
        gridCards.push(buildTitleBackgroundArticleCard({
          parsed: effectiveParsed,
          heading,
          nodes: bodyNodes,
          id,
        }));
      } else if (isMediaTitle(effectiveParsed)) {
        gridCards.push(buildImageArticleCard({
          href: effectiveParsed.href,
          src: effectiveParsed.src,
          alt: effectiveParsed.alt || title,
          id,
          summaryNodes: cardMarkupNodes(summaryText),
        }));
      } else if (effectiveParsed.href && effectiveParsed.kind === 'link') {
        gridCards.push(buildLinkedArticleCard({
          href: effectiveParsed.href,
          title,
          id,
          summary: summaryText,
        }));
      } else {
        gridCards.push(buildArticleSubcard({
          children: [heading, ...nodes],
          index: seen.size,
          title,
          variant: articleSectionVariant(nodes),
          heading,
        }));
      }
    }

    if (cursor < children.length) introNodes.push(...children.slice(cursor));

    const grid = gridCards.length ? [element('div', { className: ['article-card-grid', 'kb-article-grid'] }, gridCards)] : [];
    tree.children = finalizeNodes([...introNodes, ...grid]);
  };
}
