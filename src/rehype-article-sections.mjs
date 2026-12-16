// 文章正文构建期分组：移除重复 H1，生成 TOC，并按 H2 章节卡 / H3 小卡切成平级卡片。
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

const TOC_LABELS = new Map([
  ['一句话结论', '结论'],
  ['数据口径', '口径'],
  ['14 张卡全量清单', '清单'],
  ['按人群挑，比按“总流量”挑更靠谱', '按人群'],
  ['四个避坑点', '避坑'],
  ['不建议优先考虑的一张', '不建议'],
  ['选择建议速查', '速查'],
]);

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
  return element('div', withTitleBackground({ className: [className] }, parsed), [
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

function uniqueSlug(text, seen) {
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

export function articleTocLabel(text, index = 0) {
  const normalized = String(text ?? '').replace(/\s+/g, ' ').trim();
  return TOC_LABELS.get(normalized) || normalized.slice(0, 4) || `第${index + 1}节`;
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

function firstLinkHref(node) {
  if (!node || typeof node !== 'object') return '';
  if (isElement(node, 'a')) return String(node.properties?.href ?? '');
  for (const child of node.children ?? []) {
    const href = firstLinkHref(child);
    if (href) return href;
  }
  return '';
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
    className: ['article-card__overlay'],
    ariaLabel: label || '打开卡片',
  }, []);
}

function withOverlay(card, href = '', label = '') {
  if (!href) return card;
  const className = card.properties?.className;
  if (Array.isArray(className)) className.push(`${className[0]}--linked`);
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

export function buildArticleToc(headings = []) {
  const links = headings.map(({ id, label }, index) => element(
    'a',
    { href: `#${id}` },
    [textNode(`${String(index + 1).padStart(2, '0')} ${label}`)],
  ));
  return element(
    'nav',
    { className: ['article-toc'], ariaLabel: '文章目录' },
    [element('span', { className: ['article-toc__label'] }, [textNode('目录')]), ...links],
  );
}

export function buildArticleSectionCard({ children = [], index = 0, label = '', variant = 'prose', heading = null } = {}) {
  const extracted = extractCardBackground(children, parseCardTitleNode(heading), heading);
  const parsed = extracted.parsed;
  const effectiveChildren = extracted.nodes;
  const useBackground = shouldUseTitleBackground(parsed, effectiveChildren, heading);
  const hasMedia = !useBackground && (isMediaTitle(parsed) || hasTitleBackground(parsed));
  const variantName = useBackground ? 'background' : (hasMedia ? 'image' : variant);
  const className = ['article-section-card', `article-section-card--${variantName}`];
  if (hasMedia && !hasRenderableContent(effectiveChildren, heading)) className.push('article-section-card--image-only');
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
  const className = ['article-subcard', `article-subcard--${variantName}`];
  if (hasMedia && !hasRenderableContent(effectiveChildren, heading)) className.push('article-subcard--image-only');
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
    className: contentCardClasses({ kind: 'article' }).split(' '),
    ariaLabel: `打开：${title}`,
  }, [
    element('div', { className: ['card-head'] }, [
      element('h3', id ? { id } : {}, [textNode(title)]),
    ]),
    element('p', { className: ['card-note'] }, [textNode(summary)]),
  ]);
}

export function buildImageArticleCard({ href = '', src = '', alt = '', id = '', summaryNodes = [] } = {}) {
  const base = contentCardClasses({ kind: 'article' }).split(' ');
  const imageOnly = !hasRenderableContent(summaryNodes);
  const className = [
    ...base,
    href ? 'content-card--linked-image' : 'content-card--image',
    imageOnly && 'content-card--image-only',
  ].filter(Boolean);
  const props = href
    ? { href, className, ariaLabel: `打开图片：${alt || src}` }
    : { className, role: 'button', tabIndex: 0, ariaLabel: alt || src };
  return element(href ? 'a' : 'section', props, [
    cardMediaNode({ kind: 'image', src, alt }, id),
    ...(imageOnly ? [] : [element('p', { className: ['card-note'] }, summaryNodes)]),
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
  if (href) className.push('content-card--linked');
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
    : (id ? [element('span', { id, className: ['visually-hidden'] }, [textNode(parsed.alt || '背景图片')])] : []);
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

function isHeroCardNode(node) {
  if (!isElement(node, 'section')) return false;
  const className = Array.isArray(node.properties?.className) ? node.properties.className : [];
  return className.includes('doc-hero') || className.includes('article-hero-card');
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

function isHeroBoundary(node) {
  return isElement(node, 'h2') || isElement(node, 'h3') || isListSlot(node);
}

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
    className: [prefix, context.isRoot && 'portal-hero', media && `${prefix}--media`].filter(Boolean),
  };
  if (useBackground) properties = withTitleBackground(properties, parsed, `${prefix}--background`);
  if (!isList && parsed.hasText) properties.ariaLabelledBy = 'article-title';
  if (!isList && useBackground && !parsed.hasText) properties.ariaLabel = parsed.alt || '背景图片';

  const heroNodes = [];
  if (media) {
    const img = element('img', {
      className: [`${prefix}__media`],
      src: parsed.src,
      alt: parsed.alt || parsed.label || '',
    });
    if (parsed.kind === 'linkedImage') {
      heroNodes.push(element('a', {
        className: [`${prefix}__media-link`],
        href: parsed.href,
      }, [img]));
    } else {
      heroNodes.push(img);
    }
  } else if (parsed.hasText) {
    const headingProps = useBackground || parsed.kind === 'link'
      ? (isList ? {} : { id: 'article-title' })
      : (isList ? {} : { id: 'article-title' });
    const headingChildren = useBackground || parsed.kind === 'link'
      ? [textNode(parsed.label)]
      : (heading.children?.length ? heading.children : [textNode(parsed.label)]);
    heroNodes.push(element('h1', headingProps, headingChildren));
  }

  if (!useBackground) return [element('section', properties, [...heroNodes, ...introNodes])];

  const { before, after } = splitAtDivider(introNodes);
  return [element('section', properties, [
    backgroundWrapper(parsed, `${prefix}__title-bg`, [...heroNodes, ...before]),
    ...after,
  ])];
}

function splitByH3(nodes = []) {
  const groups = [];
  let current = [];
  for (const node of nodes) {
    if (isElement(node, 'h3')) {
      if (current.length) {
        groups.push({
          heading: isElement(current[0], 'h3') ? current[0] : null,
          children: current,
        });
      }
      current = [node];
    } else {
      current.push(node);
    }
  }
  if (current.length) {
    groups.push({
      heading: isElement(current[0], 'h3') ? current[0] : null,
      children: current,
    });
  }
  return groups;
}

export default function rehypeArticleSections() {
  return (tree, file) => {
    if (!tree || tree.type !== 'root' || !Array.isArray(tree.children)) return;

    const children = transformCardMarkup([...tree.children]);
    const context = sourceFileContext(file);
    const h1Index = children.findIndex((node) => isElement(node, 'h1'));
    if (h1Index >= 0) {
      if (context) {
        const boundaryIndex = children.findIndex((node, index) => index > h1Index && isHeroBoundary(node));
        const endIndex = boundaryIndex >= 0 ? boundaryIndex : children.length;
        const heading = children[h1Index];
        const introNodes = children.slice(h1Index + 1, endIndex);
        children.splice(h1Index, endIndex - h1Index, ...buildHeroCard({ heading, introNodes, context }));
      } else {
        children.splice(h1Index, 1);
      }
    }

    const heroNodeIndex = children.findIndex(isHeroCardNode);
    const heroNode = heroNodeIndex >= 0 ? children.splice(heroNodeIndex, 1)[0] : null;
    const heroPrefix = heroNode ? [heroNode] : [];

    const h2Indexes = [];
    children.forEach((node, index) => {
      if (isElement(node, 'h2')) h2Indexes.push(index);
    });
    if (h2Indexes.length === 0) {
      // 正文只有 H3 时（例如 H1 已整卡替换首卡），仍把 H3 与列表插槽渲染进同一网格。
      const events = [];
      children.forEach((node, index) => {
        if (isListSlot(node)) events.push({ type: 'slot', index, node });
        else if (isElement(node, 'h3')) events.push({ type: 'h3', index });
      });
    if (events.length === 0 || !events.some((event) => event.type === 'h3')) {
      tree.children = finalizeNodes([...heroPrefix, ...children]);
      return;
    }

      const seen = new Set();
      const output = [];
      const gridCards = [];
      const pendingIntro = [];
      let cursor = 0;
      let subIndex = -1;

      for (const event of events) {
        if (event.index < cursor) continue;
        pendingIntro.push(...children.slice(cursor, event.index));
        cursor = event.index + 1;
        if (event.type === 'slot') {
          gridCards.push(event.node);
          continue;
        }
        const nextIndex = events.find((candidate) => candidate.index > event.index)?.index ?? children.length;
        const group = children.slice(event.index, nextIndex);
        cursor = nextIndex;
        subIndex += 1;
        const h3 = children[event.index];
        let parsed = parseCardTitleNode(h3);
        const title = titleLabel(parsed, h3);
        const id = uniqueSlug(title, seen);
        h3.properties = { ...(h3.properties ?? {}), id };
        const extracted = extractCardBackground(group.slice(1), parsed, h3);
        const bodyNodes = extracted.nodes;
        parsed = extracted.parsed;
        const summaryText = bodyNodes.map(nodeText).join('').trim();
        if (shouldUseTitleBackground(parsed, bodyNodes, h3)) {
          gridCards.push(buildTitleBackgroundArticleCard({
            parsed,
            heading: h3,
            nodes: bodyNodes,
            id,
          }));
        } else if (isMediaTitle(parsed)) {
          gridCards.push(buildImageArticleCard({
            href: parsed.href,
            src: parsed.src,
            alt: parsed.alt || title,
            id,
            summaryNodes: cardMarkupNodes(summaryText),
          }));
        } else if (parsed.href && parsed.kind === 'link') {
          gridCards.push(buildLinkedArticleCard({
            href: parsed.href,
            title,
            id,
            summary: summaryText,
          }));
        } else {
          gridCards.push(buildArticleSubcard({
            children: [h3, ...bodyNodes],
            index: subIndex,
            title,
            variant: articleSectionVariant(bodyNodes),
            heading: h3,
          }));
        }
      }

      if (cursor < children.length) pendingIntro.push(...children.slice(cursor));
      if (pendingIntro.length) output.push(...pendingIntro);
      if (gridCards.length) output.push(element('div', { className: ['article-card-grid'] }, gridCards));
      tree.children = finalizeNodes([...heroPrefix, ...output]);
      return;
    }

    const seen = new Set();
    const h2Order = new Map(h2Indexes.map((index, order) => [index, order]));
    const headings = h2Indexes.map((nodeIndex, order) => {
      const node = children[nodeIndex];
      const parsed = parseCardTitleNode(node);
      const title = titleLabel(parsed, node);
      const id = uniqueSlug(title, seen);
      node.properties = { ...(node.properties ?? {}), id };
      return { id, label: articleTocLabel(title, order) };
    });

    // 列表占位插槽与 H2/H3 卡同处一个网格：插槽只携带来源标记，内部卡片由 CSS 提升为直接网格项。
    const events = [];
    children.forEach((node, index) => {
      if (isListSlot(node)) events.push({ type: 'slot', index, node });
      else if (isElement(node, 'h2')) {
        events.push({ type: 'h2', index, order: h2Order.get(index) });
      }
    });

    const output = [];
    let gridCards = [];
    let pendingIntro = [];
    let cursor = 0;
    const flushGrid = () => {
      if (gridCards.length) {
        output.push(element('div', { className: ['article-card-grid'] }, gridCards));
        gridCards = [];
      }
    };

    for (const event of events) {
      pendingIntro.push(...children.slice(cursor, event.index));
      cursor = event.index + 1;

      if (event.type === 'slot') {
        gridCards.push(event.node);
        continue;
      }

      const nextIndex = events.find((candidate) => candidate.index > event.index)?.index ?? children.length;
      const h2Group = children.slice(event.index, nextIndex);
      cursor = nextIndex;
      const h2 = children[event.index];
      let subIndex = -1;

      for (const group of splitByH3([...pendingIntro, ...h2Group])) {
        if (group.heading) {
          subIndex += 1;
          const h3 = group.heading;
          let parsed = parseCardTitleNode(h3);
          const title = titleLabel(parsed, h3);
          const id = uniqueSlug(title, seen);
          h3.properties = { ...(h3.properties ?? {}), id };
          const extracted = extractCardBackground(group.children.slice(1), parsed, h3);
          const bodyNodes = extracted.nodes;
          parsed = extracted.parsed;
          const summaryText = bodyNodes.map(nodeText).join('').trim();
          if (shouldUseTitleBackground(parsed, bodyNodes, h3)) {
            gridCards.push(buildTitleBackgroundArticleCard({
              parsed,
              heading: h3,
              nodes: bodyNodes,
              id,
            }));
          } else if (isMediaTitle(parsed)) {
            gridCards.push(buildImageArticleCard({
              href: parsed.href,
              src: parsed.src,
              alt: parsed.alt || title,
              id,
              summaryNodes: cardMarkupNodes(summaryText),
            }));
          } else if (parsed.href && parsed.kind === 'link') {
            gridCards.push(buildLinkedArticleCard({
              href: parsed.href,
              title,
              id,
              summary: summaryText,
            }));
          } else {
            gridCards.push(buildArticleSubcard({
              children: [h3, ...bodyNodes],
              index: subIndex,
              title,
              variant: articleSectionVariant(bodyNodes),
              heading: h3,
            }));
          }
        } else if (group.children.length) {
          gridCards.push(buildArticleSectionCard({
            children: group.children,
            index: event.order,
            label: headings[event.order].label,
            variant: articleSectionVariant(group.children),
            heading: h2,
          }));
        }
      }
      pendingIntro = [];
    }

    if (cursor < children.length) pendingIntro.push(...children.slice(cursor));
    flushGrid();
    tree.children = finalizeNodes([...heroPrefix, buildArticleToc(headings), ...output, ...pendingIntro]);
  };
}
