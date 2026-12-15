// Markdown 卡片标记统一解析：标准图片、链接图片与行内竖线按钮。
// 纯函数、零网络、零写盘；只产出 hast 节点或结构化数据，由调用方决定落位。
const LINK_TITLE_SUFFIX = String.raw`(?:\s+["'][^"']*["'])?`;
const URL_CAPTURE = String.raw`(?:[^()\s]|\([^()\s]*\))+`;
const IMAGE_PATTERN = new RegExp(String.raw`^!\[([^\]]*)\]\((${URL_CAPTURE})${LINK_TITLE_SUFFIX}\)$`);
const LINKED_IMAGE_PATTERN = new RegExp(String.raw`^\[\s*!\[([^\]]*)\]\((${URL_CAPTURE})${LINK_TITLE_SUFFIX}\)\s*\]\((${URL_CAPTURE})${LINK_TITLE_SUFFIX}\)$`);
const LINK_PATTERN = new RegExp(String.raw`^\[([^\]]+)\]\((${URL_CAPTURE})${LINK_TITLE_SUFFIX}\)$`);
const INLINE_LINKED_IMAGE_PATTERN = new RegExp(String.raw`\[\s*!\[([^\]]*)\]\((${URL_CAPTURE})${LINK_TITLE_SUFFIX}\)\s*\]\((${URL_CAPTURE})${LINK_TITLE_SUFFIX}\)`, 'g');
const INLINE_IMAGE_PATTERN = new RegExp(String.raw`!\[([^\]]*)\]\((${URL_CAPTURE})${LINK_TITLE_SUFFIX}\)`, 'g');
const INLINE_BARE_IMAGE_PATTERN = new RegExp(String.raw`!\((${URL_CAPTURE})${LINK_TITLE_SUFFIX}\)`, 'g');
const PIPE_BUTTON_PATTERN = new RegExp(String.raw`\|\s*\[([^\]]+)\]\((${URL_CAPTURE})${LINK_TITLE_SUFFIX}\)\s*\|`, 'g');
// 代码块与表格不参与竖线按钮转换：表格列分隔符属于表格语法，不应被误判成按钮标记。
const SKIP_TAGS = new Set(['code', 'pre', 'script', 'style', 'table']);

function textNode(value) {
  return { type: 'text', value: String(value ?? '') };
}

function element(tagName, properties = {}, children = []) {
  return { type: 'element', tagName, properties, children };
}

function isElement(node, tagName) {
  return Boolean(node && node.type === 'element' && (!tagName || node.tagName === tagName));
}

function hasClassName(node, name) {
  const classes = node?.properties?.className;
  return Array.isArray(classes) ? classes.includes(name) : String(classes ?? '').split(/\s+/).includes(name);
}

export function isSafeUrl(value) {
  const href = String(value ?? '').trim();
  if (!href) return false;
  if (href.startsWith('/') && !href.startsWith('//')) return true;
  return /^https?:\/\/[^\s)]+$/i.test(href);
}

function titleBackground(src, alt = '') {
  return src ? { src: String(src), alt: String(alt ?? '') } : null;
}

export function hasTitleBackground(parsed) {
  return Boolean(parsed?.background?.src);
}

export function titleBackgroundStyle(parsed) {
  if (!hasTitleBackground(parsed)) return '';
  // JSON.stringify 给出带引号的 CSS 字符串，同时转义反斜杠与双引号。
  return `--hero-image-url:url(${JSON.stringify(parsed.background.src)})`;
}

export function withTitleBackground(properties = {}, parsed = null, className = []) {
  const source = properties && typeof properties === 'object' ? properties : {};
  const props = { ...source };
  const classes = Array.isArray(source.className)
    ? [...source.className]
    : String(source.className ?? '').split(/\s+/).filter(Boolean);
  const additions = Array.isArray(className) ? className : [className];
  for (const name of additions.filter(Boolean)) {
    if (!classes.includes(name)) classes.push(name);
  }
  if (classes.length) props.className = classes;
  const style = titleBackgroundStyle(parsed);
  if (style) props.style = [style, source.style].filter(Boolean).join(';');
  return props;
}

function stripHeading(source) {
  return String(source ?? '')
    .trim()
    .replace(/^#{1,6}\s+/, '')
    .replace(/\s+#+\s*$/, '')
    .trim();
}

function extractInlineTitleImages(source) {
  let cleaned = String(source ?? '');
  const images = [];
  for (const match of cleaned.matchAll(INLINE_LINKED_IMAGE_PATTERN)) {
    images.push({ alt: match[1] || '', src: match[2], href: match[3] });
  }
  cleaned = cleaned.replace(INLINE_LINKED_IMAGE_PATTERN, '');
  for (const match of cleaned.matchAll(INLINE_IMAGE_PATTERN)) {
    images.push({ alt: match[1] || '', src: match[2], href: '' });
  }
  cleaned = cleaned.replace(INLINE_IMAGE_PATTERN, '');
  for (const match of cleaned.matchAll(INLINE_BARE_IMAGE_PATTERN)) {
    images.push({ alt: '', src: match[1], href: '' });
  }
  cleaned = cleaned.replace(INLINE_BARE_IMAGE_PATTERN, '').replace(/\s+/g, ' ').trim();
  return {
    cleaned,
    image: images.find((item) => isSafeUrl(item.src)) || null,
    fallbackAlt: images[0]?.alt || '',
    hasImageSyntax: images.length > 0,
  };
}

export function parseCardTitle(value) {
  const source = stripHeading(value);
  const linkedImage = source.match(LINKED_IMAGE_PATTERN);
  if (linkedImage) {
    const [, alt, imageSrc, href] = linkedImage;
    if (isSafeUrl(imageSrc)) {
      return {
        kind: isSafeUrl(href) ? 'linkedImage' : 'image',
        label: alt || '',
        alt: alt || '',
        src: imageSrc,
        href: isSafeUrl(href) ? href : '',
        background: titleBackground(imageSrc, alt),
        hasText: false,
      };
    }
  }

  const image = source.match(IMAGE_PATTERN);
  if (image) {
    const [, alt, imageSrc] = image;
    if (isSafeUrl(imageSrc)) {
      return {
        kind: 'image',
        label: alt || '',
        alt: alt || '',
        src: imageSrc,
        href: '',
        background: titleBackground(imageSrc, alt),
        hasText: false,
      };
    }
  }

  const inline = extractInlineTitleImages(source);
  if (inline.hasImageSyntax) {
    const background = inline.image ? titleBackground(inline.image.src, inline.image.alt) : null;
    const label = inline.cleaned;
    if (!label) {
      return {
        kind: 'image',
        label: inline.image?.alt || inline.fallbackAlt || '',
        alt: inline.image?.alt || inline.fallbackAlt || '',
        src: inline.image?.src || '',
        href: '',
        background,
        hasText: false,
      };
    }
    const inlineLink = label.match(LINK_PATTERN);
    if (inlineLink && isSafeUrl(inlineLink[2])) {
      return {
        kind: 'link',
        label: inlineLink[1],
        alt: inline.image?.alt || inline.fallbackAlt || '',
        src: inline.image?.src || '',
        href: inlineLink[2],
        background,
        hasText: true,
      };
    }
    return {
      kind: 'text',
      label,
      alt: inline.image?.alt || inline.fallbackAlt || '',
      src: inline.image?.src || '',
      href: '',
      background,
      hasText: true,
    };
  }

  const link = source.match(LINK_PATTERN);
  if (link) {
    const [, label, href] = link;
    if (isSafeUrl(href)) {
      return { kind: 'link', label, alt: '', src: '', href, hasText: true };
    }
  }

  return { kind: 'text', label: source, alt: '', src: '', href: '', hasText: Boolean(source) };
}

function findNode(node, predicate) {
  if (!node || typeof node !== 'object') return null;
  if (predicate(node)) return node;
  for (const child of node.children ?? []) {
    const found = findNode(child, predicate);
    if (found) return found;
  }
  return null;
}

export function nodeTextValue(node) {
  if (!node) return '';
  if (node.type === 'text') return String(node.value ?? '');
  if (isElement(node, 'img')) return '';
  if (Array.isArray(node.children)) return node.children.map(nodeTextValue).join('');
  return '';
}

function collectTitleImages(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (isElement(node, 'img')) {
    out.push({
      src: String(node.properties?.src ?? ''),
      alt: String(node.properties?.alt ?? ''),
    });
    return out;
  }
  for (const child of node.children ?? []) collectTitleImages(child, out);
  return out;
}

export function stripTitleImageNodes(node) {
  if (!node || typeof node !== 'object') return null;
  if (isElement(node, 'img')) return null;
  const copy = { ...node };
  if (Array.isArray(node.children)) {
    copy.children = node.children
      .map(stripTitleImageNodes)
      .filter(Boolean)
      .filter((child) => !(isElement(child, 'a') && !(child.children ?? []).length));
  }
  return copy;
}

export function parseCardTitleNode(node) {
  if (!node || typeof node !== 'object') return parseCardTitle('');

  const images = collectTitleImages(node);
  const cleanedNode = stripTitleImageNodes(node);
  const text = nodeTextValue(cleanedNode).trim();
  const safeImage = images.find((item) => isSafeUrl(item.src)) || null;
  const fallbackAlt = images[0]?.alt || '';
  const link = findNode(node, (item) => (
    isElement(item, 'a') && !hasClassName(item, 'card-button') && isSafeUrl(item.properties?.href)
  ));

  if (images.length) {
    const alt = safeImage?.alt || fallbackAlt;
    const background = safeImage ? titleBackground(safeImage.src, alt) : null;
    if (!text) {
      return {
        kind: link ? 'linkedImage' : 'image',
        label: alt,
        alt,
        src: safeImage?.src || '',
        href: link ? String(link.properties.href) : '',
        background,
        hasText: false,
      };
    }
    return {
      kind: link ? 'link' : 'text',
      label: text,
      alt,
      src: safeImage?.src || '',
      href: link ? String(link.properties.href) : '',
      background,
      hasText: true,
    };
  }

  const parsedText = parseCardTitle(text);
  // GFM 会把 `!(https://...)` 中的 URL 自动转成链接；先识别裸图语法，避免误判成普通链接卡。
  if (parsedText.background) return parsedText;

  if (link) {
    return {
      kind: 'link',
      label: text,
      alt: '',
      src: '',
      href: String(link.properties.href),
      hasText: Boolean(text),
    };
  }

  return parsedText;
}

export function cardMarkupNodes(value) {
  const source = String(value ?? '');
  const output = [];
  let cursor = 0;
  for (const match of source.matchAll(PIPE_BUTTON_PATTERN)) {
    if (match.index > cursor) output.push(textNode(source.slice(cursor, match.index)));
    const [, label, href] = match;
    if (isSafeUrl(href)) {
      output.push(element('a', {
        href: String(href),
        className: ['card-button'],
      }, [textNode(label)]));
    } else {
      output.push(textNode(label));
    }
    cursor = match.index + match[0].length;
  }
  if (cursor < source.length) output.push(textNode(source.slice(cursor)));
  return output.length ? output : [textNode('')];
}

function hasTrailingPipe(node) {
  return node?.type === 'text' && /\|\s*$/.test(String(node.value ?? ''));
}

function hasLeadingPipe(node) {
  return node?.type === 'text' && /^\s*\|/.test(String(node.value ?? ''));
}

function stripPipe(node, leading) {
  if (node?.type !== 'text') return;
  const value = String(node.value ?? '');
  node.value = leading ? value.replace(/^\s*\|/, '') : value.replace(/\|\s*$/, '');
}

function addButtonClass(node) {
  const classes = Array.isArray(node.properties?.className)
    ? [...node.properties.className]
    : String(node.properties?.className ?? '').split(/\s+/).filter(Boolean);
  if (!classes.includes('card-button')) classes.push('card-button');
  node.properties = { ...(node.properties ?? {}), className: classes };
  return node;
}

// Markdown 会先把 [文字](url) 解析成 <a>，竖线留在相邻文本节点里。
// 这里按「尾竖线文本 + 链接 + 首竖线文本」的兄弟结构补一次按钮转换。
export function transformCardButtonNodes(nodes = []) {
  const output = [];
  for (let index = 0; index < nodes.length; index += 1) {
    const current = nodes[index];
    const previous = index > 0 ? nodes[index - 1] : null;
    const next = index < nodes.length - 1 ? nodes[index + 1] : null;

    if (
      previous && next
      && hasTrailingPipe(previous)
      && isElement(current, 'a')
      && !hasClassName(current, 'card-button')
      && hasLeadingPipe(next)
    ) {
      stripPipe(previous, false);
      stripPipe(next, true);
      if (isSafeUrl(current.properties?.href)) {
        output.push(addButtonClass(current));
      } else {
        output.push(textNode(nodeTextValue(current)));
      }
      if (String(next.value ?? '')) output.push(next);
      index += 1;
      continue;
    }

    output.push(current);
  }
  return output.filter((node) => !(node?.type === 'text' && String(node.value ?? '') === ''));
}

export function transformCardMarkup(nodes = []) {
  const output = [];
  for (const node of nodes ?? []) {
    if (isElement(node) && SKIP_TAGS.has(node.tagName)) {
      output.push(node);
      continue;
    }
    if (node?.type === 'text') {
      output.push(...cardMarkupNodes(node.value));
      continue;
    }
    if (Array.isArray(node?.children)) {
      node.children = transformCardButtonNodes(transformCardMarkup(node.children));
    }
    output.push(node);
  }
  return transformCardButtonNodes(output);
}

export function cardMediaNode(parsed, id = '') {
  const image = parsed?.kind === 'image' || parsed?.kind === 'linkedImage' ? parsed : null;
  const properties = { className: ['card-media'] };
  if (id) properties.id = id;
  return element('div', properties, [
    element('img', {
      src: image.src,
      alt: image.alt || image.label || '',
      loading: 'lazy',
    }),
  ]);
}

export function isMediaTitle(parsed) {
  return parsed?.kind === 'image' || parsed?.kind === 'linkedImage';
}
