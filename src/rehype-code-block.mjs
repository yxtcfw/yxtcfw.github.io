// 构建期代码块保持原始 <pre><code>：只移除 remark-code-label 注入的标签哨兵，
// 不再生成代码卡外壳、语言角标或复制按钮。纯 hast 变换，零客户端脚本、零网络、零真源写入。
import { CODE_LABEL_MARKER } from './remark-code-label.mjs';

function isElement(node, tagName) {
  return Boolean(node && node.type === 'element' && node.tagName === tagName);
}

function hasClass(node, className) {
  const properties = node?.properties ?? {};
  const classes = properties.className ?? properties.class;
  return Array.isArray(classes) ? classes.includes(className) : String(classes ?? '').split(/\s+/).includes(className);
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

// 兼容 Shiki 的 span.line 与纯文本 code：删掉哨兵行，避免自定义标签污染原始代码块。
function stripLabelMarker(pre) {
  if (pre.properties) {
    delete pre.properties.dataCodeLabel;
    delete pre.properties['data-code-label'];
  }
  const code = (pre.children ?? []).find((child) => isElement(child, 'code'));
  if (!code || !Array.isArray(code.children)) return;
  const children = code.children;
  const lineIndex = children.findIndex((child) => (
    isElement(child, 'span')
    && hasClass(child, 'line')
    && nodeText(child).trim().startsWith(CODE_LABEL_MARKER)
  ));
  if (lineIndex >= 0) {
    children.splice(lineIndex, 1);
    removeWhitespaceNode(children, lineIndex);
    removeWhitespaceNode(children, lineIndex - 1);
    return;
  }
  for (const child of children) {
    if (child?.type !== 'text') continue;
    const raw = String(child.value ?? '');
    const index = raw.indexOf(CODE_LABEL_MARKER);
    if (index < 0) continue;
    const after = raw.slice(index + CODE_LABEL_MARKER.length);
    const [, ...rest] = after.split('\n');
    child.value = rest.join('\n');
    return;
  }
}

function visit(node) {
  if (!node || !Array.isArray(node.children)) return;
  for (const child of node.children) {
    if (isElement(child, 'pre') && (child.children ?? []).some((grandchild) => isElement(grandchild, 'code'))) {
      stripLabelMarker(child);
      continue;
    }
    visit(child);
  }
}

export default function rehypeCodeBlock() {
  return (tree) => {
    if (!tree || tree.type !== 'root') return;
    visit(tree);
  };
}
