// Markdown 卡片标记统一解析：标准图片、链接图片与行内竖线按钮。
// 纯函数、零网络、零写盘；只产出 hast 节点或结构化数据，由调用方决定落位。
const LINK_TITLE_SUFFIX = String.raw`(?:\s+["'][^"']*["'])?`;
const URL_CAPTURE = String.raw`(?:[^()\s]|\([^()\s]*\))+`;
const IMAGE_PATTERN = new RegExp(String.raw`^!\[([^\]]*)\]\((${URL_CAPTURE})${LINK_TITLE_SUFFIX}\)$`);
const LINKED_IMAGE_PATTERN = new RegExp(String.raw`^\[\s*!\[([^\]]*)\]\((${URL_CAPTURE})${LINK_TITLE_SUFFIX}\)\s*\]\((${URL_CAPTURE})${LINK_TITLE_SUFFIX}\)$`);
const LINK_PATTERN = new RegExp(String.raw`^\[([^\]]+)\]\((${URL_CAPTURE})${LINK_TITLE_SUFFIX}\)$`);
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

function stripHeading(source) {
  return String(source ?? '')
    .trim()
    .replace(/^#{1,6}\s+/, '')
    .replace(/\s+#+\s*$/, '')
    .trim();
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
      };
    }
  }

  const image = source.match(IMAGE_PATTERN);
  if (image) {
    const [, alt, imageSrc] = image;
    if (isSafeUrl(imageSrc)) {
      return { kind: 'image', label: alt || '', alt: alt || '', src: imageSrc, href: '' };
    }
  }

  const link = source.match(LINK_PATTERN);
  if (link) {
    const [, label, href] = link;
    if (isSafeUrl(href)) {
      return { kind: 'link', label, alt: '', src: '', href };
    }
  }

  return { kind: 'text', label: source, alt: '', src: '', href: '' };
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
  if (isElement(node, 'img')) return String(node.properties?.alt ?? '');
  if (Array.isArray(node.children)) return node.children.map(nodeTextValue).join('');
  return '';
}

export function parseCardTitleNode(node) {
  if (!node || typeof node !== 'object') return parseCardTitle('');

  const image = findNode(node, (item) => isElement(item, 'img'));
  if (image) {
    const src = String(image.properties?.src ?? '');
    const alt = String(image.properties?.alt ?? nodeTextValue(node).trim());
    if (!isSafeUrl(src)) return { kind: 'text', label: alt, alt: '', src: '', href: '' };
    const link = findNode(node, (item) => (
      isElement(item, 'a') && !hasClassName(item, 'card-button') && isSafeUrl(item.properties?.href)
    ));
    if (link) {
      return {
        kind: 'linkedImage',
        label: alt,
        alt,
        src,
        href: String(link.properties.href),
      };
    }
    return { kind: 'image', label: alt, alt, src, href: '' };
  }

  const link = findNode(node, (item) => (
    isElement(item, 'a') && !hasClassName(item, 'card-button') && isSafeUrl(item.properties?.href)
  ));
  if (link) {
    return {
      kind: 'link',
      label: nodeTextValue(node).trim(),
      alt: '',
      src: '',
      href: String(link.properties.href),
    };
  }

  return parseCardTitle(nodeTextValue(node).trim());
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
