// 构建期代码块卡片化：把 Markdown 生成的 <pre><code> 包进统一代码卡，
// 补语言标签与复制按钮。纯 hast 变换，不复制内容、不写真源；复制动作由页面内联小脚本处理。
import { CODE_LABEL_MARKER } from './remark-code-label.mjs';

const LANGUAGE_LABELS = new Map([
  ['js', 'JavaScript'],
  ['javascript', 'JavaScript'],
  ['jsx', 'JSX'],
  ['ts', 'TypeScript'],
  ['typescript', 'TypeScript'],
  ['tsx', 'TSX'],
  ['json', 'JSON'],
  ['jsonc', 'JSONC'],
  ['html', 'HTML'],
  ['css', 'CSS'],
  ['scss', 'SCSS'],
  ['bash', 'Bash'],
  ['sh', 'Shell'],
  ['shell', 'Shell'],
  ['zsh', 'Zsh'],
  ['py', 'Python'],
  ['python', 'Python'],
  ['md', 'Markdown'],
  ['markdown', 'Markdown'],
  ['yaml', 'YAML'],
  ['yml', 'YAML'],
  ['xml', 'XML'],
  ['sql', 'SQL'],
  ['go', 'Go'],
  ['rust', 'Rust'],
  ['java', 'Java'],
  ['php', 'PHP'],
  ['ruby', 'Ruby'],
  ['dockerfile', 'Dockerfile'],
  ['text', 'Text'],
  ['plain', 'Text'],
  ['plaintext', 'Text'],
]);

function isElement(node, tagName) {
  return Boolean(node && node.type === 'element' && node.tagName === tagName);
}

function hasClass(node, className) {
  const properties = node?.properties ?? {};
  const classes = properties.className ?? properties.class;
  return Array.isArray(classes) ? classes.includes(className) : String(classes ?? '').split(/\s+/).includes(className);
}

function textNode(value) {
  return { type: 'text', value: String(value ?? '') };
}

function element(tagName, properties = {}, children = []) {
  return { type: 'element', tagName, properties, children };
}

function nodeText(node) {
  if (!node) return '';
  if (node.type === 'text') return String(node.value ?? '');
  return (node.children ?? []).map(nodeText).join('');
}

function removeWhitespaceNode(children, index) {
  const node = children[index];
  if (node && node.type === 'text' && !String(node.value ?? '').trim()) {
    children.splice(index, 1);
  }
}

// 优先读 remark 挂上的 data-code-label；Shiki 丢弃该属性时，读取并删除哨兵首行。
function extractCustomLabel(pre) {
  const direct = pre.properties?.dataCodeLabel ?? pre.properties?.['data-code-label'];
  if (direct) return String(direct).trim();

  const code = (pre.children ?? []).find((child) => isElement(child, 'code'));
  if (!code || !Array.isArray(code.children)) return '';
  const children = code.children;
  const lineIndex = children.findIndex((child) => (
    isElement(child, 'span')
    && hasClass(child, 'line')
    && nodeText(child).trim().startsWith(CODE_LABEL_MARKER)
  ));
  if (lineIndex >= 0) {
    const label = nodeText(children[lineIndex]).trim().slice(CODE_LABEL_MARKER.length).trim();
    children.splice(lineIndex, 1);
    removeWhitespaceNode(children, lineIndex);
    removeWhitespaceNode(children, lineIndex - 1);
    return label;
  }

  // 兼容未走 Shiki 的纯文本 code：哨兵在首行文本节点里。
  for (const child of children) {
    if (child?.type !== 'text') continue;
    const raw = String(child.value ?? '');
    const index = raw.indexOf(CODE_LABEL_MARKER);
    if (index < 0) continue;
    const after = raw.slice(index + CODE_LABEL_MARKER.length);
    const [labelLine, ...rest] = after.split('\n');
    child.value = rest.join('\n');
    return labelLine.trim();
  }
  return '';
}

function languagesFromClasses(value) {
  const classes = Array.isArray(value) ? value : String(value ?? '').split(/\s+/);
  return classes
    .map((name) => String(name ?? ''))
    .filter((name) => /^(?:language|lang)-/i.test(name))
    .map((name) => name.replace(/^(?:language|lang)-/i, '').toLowerCase())
    .filter(Boolean);
}

function languageLabel(pre) {
  const candidates = [
    pre.properties?.dataLanguage,
    ...languagesFromClasses(pre.properties?.className),
  ];
  const code = (pre.children ?? []).find((child) => isElement(child, 'code'));
  if (code) candidates.push(...languagesFromClasses(code.properties?.className));

  const raw = candidates
    .map((value) => String(value ?? '').trim().toLowerCase())
    .find(Boolean);
  if (!raw) return 'Text';
  return LANGUAGE_LABELS.get(raw) || raw.toUpperCase();
}

function decorate(pre) {
  const customLabel = extractCustomLabel(pre);
  const label = customLabel || languageLabel(pre);
  const bar = element('div', { className: ['code-block__bar', 'kb-code-bar'] }, [
    element('span', { className: ['code-block__lang', 'kb-code-lang'] }, [textNode(label)]),
    element('button', {
      className: ['code-copy', 'kb-code-copy'],
      type: 'button',
      title: '点击复制代码',
      ariaLabel: '复制代码',
      ariaLive: 'polite',
    }, [textNode('复制')]),
  ]);

  return element('div', { className: ['code-block', 'kb-code-block'] }, [bar, pre]);
}

function visit(node, parent = null) {
  if (!node || !Array.isArray(node.children)) return;
  for (let index = 0; index < node.children.length; index += 1) {
    const child = node.children[index];
    if (isElement(child, 'pre')
      && !hasClass(parent, 'code-block')
      && (child.children ?? []).some((grandchild) => isElement(grandchild, 'code'))) {
      if (child.properties?.tabIndex === undefined) {
        child.properties = { ...(child.properties ?? {}), tabIndex: 0 };
      }
      node.children[index] = decorate(child);
      continue;
    }
    visit(child, node);
  }
}

export default function rehypeCodeBlock() {
  return (tree) => {
    if (!tree || tree.type !== 'root') return;
    visit(tree);
  };
}
