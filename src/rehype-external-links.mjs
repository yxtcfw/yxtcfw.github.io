// 构建期外链统一：识别绝对 http(s) / 协议相对链接，新标签页打开并补 SEO/安全 rel。
// 纯 hast 变换，零客户端脚本、零网络、零真源写入；站内相对链接（/、#、./）保持原样。

const EXTERNAL_HREF = /^(?:https?:)?\/\//i;
const REQUIRED_REL = ['noopener', 'noreferrer'];

/**
 * 判定 href 是否为站外链接。
 * 未配置 siteUrl 时，所有绝对 http(s) / 协议相对链接都视为站外；
 * 配置 siteUrl 后，同 host 的绝对链接视为站内。
 */
export function isExternalHref(href, siteUrl = '') {
  const value = String(href ?? '').trim();
  if (!EXTERNAL_HREF.test(value)) return false;

  const site = String(siteUrl ?? '').trim();
  if (!site) return true;

  try {
    return new URL(value, site).hostname !== new URL(site).hostname;
  } catch {
    return true;
  }
}

// 合并必需 rel token，保留已有值（如 nofollow），去重且幂等。
export function mergeExternalRel(rel) {
  const tokens = [...new Set(String(rel ?? '')
    .split(/\s+/)
    .map((token) => token.trim().toLowerCase())
    .filter(Boolean))];
  for (const token of REQUIRED_REL) {
    if (!tokens.includes(token)) tokens.push(token);
  }
  return tokens.join(' ');
}

function decorate(node, siteUrl) {
  if (!node || node.type !== 'element' || node.tagName !== 'a') return;
  const href = String(node.properties?.href ?? '');
  if (!isExternalHref(href, siteUrl)) return;
  node.properties = {
    ...(node.properties ?? {}),
    target: '_blank',
    rel: mergeExternalRel(node.properties?.rel),
  };
}

function visit(nodes, siteUrl) {
  for (const node of nodes ?? []) {
    if (!node || typeof node !== 'object') continue;
    decorate(node, siteUrl);
    if (Array.isArray(node.children)) visit(node.children, siteUrl);
  }
}

export default function rehypeExternalLinks(options = {}) {
  const siteUrl = String(options.siteUrl ?? process.env.SITE_URL ?? '');
  return (tree) => {
    if (!tree || tree.type !== 'root') return;
    visit(tree.children, siteUrl);
  };
}
