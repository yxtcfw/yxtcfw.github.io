// 文章正文构建期分组：H1/H2/H3 是平级卡片层级，只决定卡片尺寸，均可以有 0/1/多个。
// 不生成目录；对话卡由 ContentRoute 固定为页面首卡，与此处网格无关。
// 纯 hast 变换，零客户端脚本、零网络、零真源写入。
import path from 'node:path';
import fs from 'node:fs';
import { contentCardClasses } from './content-card.mjs';
import { CONTENT_DIR, PROJECT_ROOT, parseContentFrontMatter } from './content-routes.mjs';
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

export function buildTitleBackgroundArticleCard({ parsed = null, heading = null, nodes = [], id = '', showHeading = true } = {}) {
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
  if (!href && parsed.hasText && id && showHeading) props.ariaLabelledBy = id;
  if (!href && (!parsed.hasText || !showHeading)) {
    props.role = 'img';
    props.ariaLabel = parsed.label || parsed.alt || '背景图片';
  }
  const { before, after } = splitAtDivider(nodes);
  const headingNodes = !showHeading
    ? []
    : (parsed.hasText
      ? [element('h3', id ? { id } : {}, [textNode(parsed.label)])]
      : (id ? [element('span', { id, className: ['visually-hidden', 'sr-only'] }, [textNode(parsed.alt || '背景图片')])] : []));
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

// 从文件 front matter 读取页面标题，作为用户气泡文本（与 [slug].astro 的 route.title 同源）。
function titleFromFile(file) {
  const raw = String(file?.path ?? file?.history?.[0] ?? '');
  if (!raw) return '';
  const candidates = path.isAbsolute(raw)
    ? [raw]
    : [path.resolve(PROJECT_ROOT, raw), path.resolve(CONTENT_DIR, raw)];
  const target = candidates.find((candidate) => {
    const relative = path.relative(CONTENT_DIR, candidate).split(path.sep).join('/');
    return relative && !relative.startsWith('..') && !path.isAbsolute(relative);
  }) ?? candidates[0];
  try {
    const meta = parseContentFrontMatter(fs.readFileSync(target, 'utf8')).meta;
    return String(meta.title || '').trim();
  } catch (_) {
    return '';
  }
}

// ---- 对话气泡包装（整页对话流）----
// 所有内容标题（H1/H2/H3）作为右侧用户提问气泡，对应正文与列表插槽作为左侧助手回复气泡。
// 卡片节点本身追加 bubble class 充当气泡外壳，避免「气泡内再套卡片」的框中框；
// H2/H3 的锚点 id 迁到用户标题气泡内的语义标题上，导览/搜索锚点仍可滚到对应提问。
const USER_BUBBLE_CLASSES = ['kb-chat-bubble', 'kb-chat-bubble-user', 'kb-thread-bubble', 'kb-thread-bubble-user'];
const ASSISTANT_BUBBLE_CLASSES = ['kb-chat-bubble', 'kb-chat-bubble-assistant', 'kb-thread-bubble', 'kb-thread-bubble-assistant'];

function asBubble(node, kind) {
  if (!node || typeof node !== 'object' || !node.properties) return node;
  const extra = kind === 'user' ? USER_BUBBLE_CLASSES : ASSISTANT_BUBBLE_CLASSES;
  const className = Array.isArray(node.properties.className) ? node.properties.className : [];
  node.properties = { ...node.properties, className: [...className, ...extra] };
  return node;
}

function wrapThreadRow(node, kind) {
  const rowClass = kind === 'user' ? 'kb-chat-row-user' : 'kb-chat-row-assistant';
  return element('div', { className: ['kb-chat-row', rowClass, 'kb-thread-row'] }, [node]);
}

function asCardList(result) {
  if (!result) return [];
  return Array.isArray(result) ? result : [result];
}

// 标记由标题拆出的正文助手气泡，便于验收区分正文卡与列表插槽导航卡。
function markBodyBubble(node) {
  if (!node || typeof node !== 'object' || !node.properties) return node;
  const className = Array.isArray(node.properties.className) ? node.properties.className : [];
  node.properties = { ...node.properties, className: [...className, 'kb-thread-body-bubble'] };
  return node;
}

// 页面标题用户气泡：右侧提问气泡，只放标题文本，模拟用户向助手发起的提问。
export function buildUserTitleBubble(text) {
  const bubble = element('div', {
    className: ['kb-thread-bubble', 'kb-thread-bubble-user', 'kb-chat-bubble', 'kb-chat-bubble-user'],
  }, [textNode(String(text ?? '').trim())]);
  return wrapThreadRow(bubble, 'user');
}

// 章节标题用户气泡：保留语义标题与锚点 id，正文助手气泡不再重复标题。
export function buildUserHeadingBubble({ text = '', id = '', tag = 'h2' } = {}) {
  const heading = element(tag, id ? { id } : {}, [textNode(String(text ?? '').trim())]);
  const bubble = element('div', {
    className: [
      'kb-thread-bubble', 'kb-thread-bubble-user', 'kb-chat-bubble', 'kb-chat-bubble-user',
      'kb-thread-heading-bubble',
    ],
  }, [heading]);
  return wrapThreadRow(bubble, 'user');
}

// H1 引导正文：作为紧随标题之后的助手气泡，保留段落/按钮/背景等原有节点。
function buildIntroAssistantBubble(nodes = []) {
  if (!nodes.length) return [];
  const bubble = asBubble(
    element('section', { className: ['kb-thread-intro', 'article-section-card', 'kb-section-card'] }, transformNodes(nodes)),
    'assistant',
  );
  return [wrapThreadRow(bubble, 'assistant')];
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

    const seen = new Set();
    // 每项记录 kind：'row' 已是完整对话行（H1 标题气泡/引导气泡），其余为待包装的卡片节点。
    const gridCards = [];
    const introNodes = [];
    const hasH1 = events.some((event) => event.type === 'h1');

    if (events.length === 0) {
      // 无标题事件也要把用户气泡与散落正文包装成对话流；无内容时保持原样。
      const metaTitle = titleFromFile(file);
      if (metaTitle) gridCards.push({ node: buildUserTitleBubble(metaTitle), kind: 'row' });
      if (children.length) {
        const prose = asBubble(
          element('section', { className: ['kb-thread-intro', 'article-section-card', 'kb-section-card'] }, transformNodes(children)),
          'assistant',
        );
        gridCards.push({ node: wrapThreadRow(prose, 'assistant'), kind: 'row' });
      }
      if (gridCards.length) {
        tree.children = finalizeNodes([
          element('div', { className: ['article-card-grid', 'kb-thread'] }, gridCards.map(({ node }) => node)),
        ]);
      } else {
        tree.children = finalizeNodes(children);
      }
      return;
    }
    // 无 H1 的页面（如合集首页）用 frontmatter title 补一条用户气泡，保证每页都有"提问"。
    if (!hasH1) {
      const metaTitle = titleFromFile(file);
      if (metaTitle) gridCards.push({ node: buildUserTitleBubble(metaTitle), kind: 'row' });
    }
    let cursor = 0;

    for (let i = 0; i < events.length; i += 1) {
      const event = events[i];
      introNodes.push(...children.slice(cursor, event.index));
      cursor = event.index + 1;

      if (event.type === 'slot') {
        // 列表插槽已由 rehype-list-insert 展开为「用户标题 / AI 简介」消息行，直接摊平进对话流。
        const slotRows = (event.node.children ?? []).flatMap((child) => {
          const classes = Array.isArray(child?.properties?.className) ? child.properties.className : [];
          if (classes.includes('kb-list-chat-row')) return [child];
          if (classes.includes('kb-list-chat-thread')) return child.children ?? [];
          return [];
        });
        slotRows.forEach((node) => gridCards.push({ node, kind: 'row' }));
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
        // 标题做用户气泡：正文 MD 的 H1 文本即"提问"；引导正文作为紧随其后的助手气泡。
        // 用 frontmatter title 优先（与页面 title 同源），缺失时回退到 H1 文本。
        const metaTitle = titleFromFile(file);
        const titleText = metaTitle || nodeTextValue(heading).trim() || title;
        gridCards.push({ node: buildUserTitleBubble(titleText), kind: 'row' });
        buildIntroAssistantBubble(bodyNodes).forEach((node) => gridCards.push({ node, kind: 'row' }));
        continue;
      }

      if (event.type === 'h2') {
        gridCards.push({ node: buildUserHeadingBubble({ text: title, id, tag: 'h2' }), kind: 'row' });
        if (hasRenderableContent(bodyNodes) || hasTitleBackground(parsed) || isMediaTitle(parsed)) {
          gridCards.push({
            node: markBodyBubble(buildArticleSectionCard({
              children: bodyNodes,
              index: seen.size,
              label: title,
              title,
              variant: articleSectionVariant(bodyNodes),
              heading,
            })),
            kind: 'assistant',
          });
        }
        continue;
      }

      // H3 小卡：标题先做用户气泡，正文保留背景/图片/链接/prose 四类助手卡变体。
      const extracted = extractCardBackground(bodyNodes, parsed, heading);
      const nodes = extracted.nodes;
      const effectiveParsed = extracted.parsed;
      const summaryText = nodes.map(nodeText).join('').trim();

      gridCards.push({ node: buildUserHeadingBubble({ text: title, id, tag: 'h3' }), kind: 'row' });
      if (!hasRenderableContent(nodes) && !hasTitleBackground(effectiveParsed) && !isMediaTitle(effectiveParsed)) continue;

      let subcard;
      if (shouldUseTitleBackground(effectiveParsed, nodes, heading)) {
        subcard = buildTitleBackgroundArticleCard({
          parsed: effectiveParsed,
          heading,
          nodes: bodyNodes,
          id: '',
          showHeading: false,
        });
      } else if (isMediaTitle(effectiveParsed)) {
        subcard = buildImageArticleCard({
          href: effectiveParsed.href,
          src: effectiveParsed.src,
          alt: effectiveParsed.alt || title,
          id: '',
          summaryNodes: cardMarkupNodes(summaryText),
        });
      } else {
        subcard = buildArticleSubcard({
          children: nodes,
          index: seen.size,
          title,
          variant: articleSectionVariant(nodes),
          heading,
        });
      }
      asCardList(subcard).forEach((node) => gridCards.push({ node: markBodyBubble(node), kind: 'assistant' }));
    }

    if (cursor < children.length) introNodes.push(...children.slice(cursor));

    // 包装成对话流：标题用户气泡在右、章节助手气泡在左，按文档顺序纵向排列。
    const threadRows = gridCards.map(({ node, kind }) => (
      kind === 'row' ? node : wrapThreadRow(asBubble(node, kind), kind)
    ));
    const grid = threadRows.length
      ? [element('div', { className: ['article-card-grid', 'kb-thread'] }, threadRows)]
      : [];
    tree.children = finalizeNodes([...introNodes, ...grid]);
  };
}
