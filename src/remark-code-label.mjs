// Markdown 代码块自定义角标：把 fenced code 的 meta 里的 label="..." 提取出来，
// 挂到 code 节点的 hProperties，供后续 rehype-code-block 生成角标。
// 纯 mdast 变换，零客户端脚本、零网络、零真源写入。
const LABEL_PATTERN = /(?:^|\s)label=(?:"([^"]*)"|'([^']*)'|([^\s]+))/i;
// 用哨兵首行把 label 带过 Astro/Shiki；rehype-code-block 会提取并删除该行。
export const CODE_LABEL_MARKER = 'KB_CODE_LABEL:';

function visit(node, callback) {
  if (!node || typeof node !== 'object') return;
  callback(node);
  if (Array.isArray(node.children)) {
    for (const child of node.children) visit(child, callback);
  }
}

export default function remarkCodeLabel() {
  return (tree) => {
    if (!tree || tree.type !== 'root') return;
    visit(tree, (node) => {
      if (!node || node.type !== 'code') return;
      const match = String(node.meta ?? '').match(LABEL_PATTERN);
      if (!match) return;
      const label = String(match[1] ?? match[2] ?? match[3] ?? '').trim();
      if (!label) return;
      node.data = node.data ?? {};
      node.data.hProperties = {
        ...(node.data.hProperties ?? {}),
        'data-code-label': label,
      };
      node.value = `${CODE_LABEL_MARKER}${label}\n${String(node.value ?? '')}`;
    });
  };
}
