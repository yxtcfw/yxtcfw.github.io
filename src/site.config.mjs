// 站点配置真源：域名与基础元信息，构建期读取；零网络、零客户端依赖。
//
// 域名语义：PLACEHOLDER_SITE_URL 是"未配置"哨兵值，永远不该等于真实域名。
// - SITE_URL 保持占位哨兵时：canonical / og:url 不输出（避免权重指向占位域名），
//   sitemap.xml / robots.txt 仍生成但带醒目提示。
// - SITE_URL 填入真实域名（含 https://、末尾无斜杠）后：canonical / og:url /
//   sitemap / robots 全部自动联动生效。
// ⚠️ 不要把真实域名写进 PLACEHOLDER_SITE_URL，否则会被判为"未配置"。

const PLACEHOLDER_SITE_URL = 'https://example.com';

export const SITE_URL = 'https://hk.yxtcfw.cn';
export const SITE_NAME = 'kb-project';
export const SITE_DESCRIPTION = 'kb-project · 一份数据，四处消费';
export const SITE_LANG = 'zh-CN';
export const SITE_LOCALE = 'zh_CN';

export function isValidSiteUrl(value) {
  try {
    const url = new URL(String(value ?? '').trim());
    return (url.protocol === 'https:' || url.protocol === 'http:') && Boolean(url.hostname);
  } catch {
    return false;
  }
}

export function isSiteUrlConfigured(value = SITE_URL) {
  const text = String(value ?? '').trim();
  return Boolean(text) && text !== PLACEHOLDER_SITE_URL && isValidSiteUrl(text);
}

// 环境变量优先，构建期 astro.config 与 sitemap/robots 端点共用，避免域名分裂。
export function resolveSiteUrl(env = process.env) {
  const fromEnv = String(env?.SITE_URL ?? '').trim();
  return fromEnv || SITE_URL;
}

// 返回可用于绝对 URL 拼接的 origin（末尾无斜杠）。占位期间返回占位值，保证产物结构完整。
export function siteOrigin(value = SITE_URL) {
  if (!isSiteUrlConfigured(value)) return PLACEHOLDER_SITE_URL;
  return String(value).trim().replace(/\/+$/, '');
}

// ---- header 菜单配置 ----

// 左上角站点标识：文字与跳转地址。
export const SITE_BRAND = Object.freeze({ label: 'kb-project', href: '/' });

// 主导航菜单项，按数组顺序渲染。
// - label:   显示文字
// - href:    站内路径（/ 开头）或站外绝对 URL（http(s)）
// - enabled: false 时不渲染，便于临时下架
// - external: true 强制按外链处理；http(s) 的 href 也会自动识别为外链
export const NAV_ITEMS = Object.freeze([
  { label: '文章', href: '/districe/', enabled: true },
]);

// 站外地址判定：http(s) 绝对 URL 或显式的 external 标记。
export function isExternalNavItem(item) {
  if (!item) return false;
  if (item.external === true) return true;
  return /^https?:\/\//i.test(String(item.href ?? '').trim());
}

// 当前页高亮：前缀匹配。
// - 首页 href='/' 只精确匹配 '/'，避免所有页面都高亮首页。
// - 其他站内项 /districe/ 匹配自身及子路径 /districe/xxx/。
// - 站外项不高亮。
export function isNavItemActive(item, pathname) {
  if (!item || isExternalNavItem(item)) return false;
  const href = String(item.href ?? '').trim();
  const path = String(pathname ?? '/');
  if (!href.startsWith('/') || href.startsWith('//')) return false;
  if (href === '/') return path === '/';
  const base = href.replace(/\/+$/, '');
  return path === href || path === base || path.startsWith(`${base}/`);
}
