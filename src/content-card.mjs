// AM-3 · 文章与门户导航卡共用的视图投影。
// 纯函数、零副作用：只把不同来源的元数据投影成同一个四行卡片模型，
// 不读正文、不写真源、不决定路由。详情/正文边界仍由各页面自己负责。
export const CONTENT_CARD_KINDS = Object.freeze(['nav', 'article', 'entry']);

function text(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

export function contentCardClasses({ kind = 'nav', className = '' } = {}) {
  if (!CONTENT_CARD_KINDS.includes(kind)) {
    throw new Error(`未知卡片类型：${kind}`);
  }
  const base = text(className) || 'card';
  // 首页门户卡沿用 AM-2 的精确 class 门禁，不追加修饰类。
  if (kind === 'nav' && text(className)) return base;
  return [base, 'content-card', `content-card--${kind}`].filter(Boolean).join(' ');
}

export function toContentCard(item = {}, kind = 'nav') {
  if (!CONTENT_CARD_KINDS.includes(kind)) {
    throw new Error(`未知卡片类型：${kind}`);
  }
  const stats = Array.isArray(item.stats) ? item.stats : [];
  const tags = Array.isArray(item.tags) ? item.tags.map(text).filter(Boolean) : [];
  return {
    kind,
    title: text(item.title),
    badge: text(item.badge),
    summary: text(item.summary ?? item.description),
    foot: {
      primary: text(item.footPrimary ?? item.subtitle),
      secondary: text(item.footSecondary),
    },
    href: text(item.href),
    stats,
    tags,
    ariaLabel: text(item.ariaLabel),
  };
}
