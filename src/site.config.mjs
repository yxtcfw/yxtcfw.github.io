// 站点配置门面：默认导出来自 content/site.config.json；页面按路由读取分发单元配置。
// 零网络、零客户端依赖；构建期解析。
//
// 域名语义：PLACEHOLDER_SITE_URL 是"未配置"哨兵值，永远不该等于真实域名。
// - 域名未配置时：canonical / og:url 不输出，避免权重指向占位域名。
// - 域名已配置时：canonical / og:url / sitemap / robots 自动联动生效。
import {
  DEFAULT_SITE,
  ROOT_SITE_ID,
  getSiteConfigForPath,
  getSiteIdForPath,
  loadSiteConfig,
  normalizeAiChat,
} from './site-loader.mjs';

export { getSiteConfigForPath, getSiteIdForPath, loadSiteConfig, normalizeAiChat, ROOT_SITE_ID };

const PLACEHOLDER_SITE_URL = 'https://example.com';

export const SITE_ID = DEFAULT_SITE.id;
export const SITE_URL = DEFAULT_SITE.url || PLACEHOLDER_SITE_URL;
export const SITE_NAME = DEFAULT_SITE.name;
export const SITE_DESCRIPTION = DEFAULT_SITE.description;
export const SITE_LANG = DEFAULT_SITE.lang;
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

// 环境变量优先；第二参数允许按当前路由使用分发单元自己的域名。
export function resolveSiteUrl(env = process.env, site = DEFAULT_SITE) {
  const fromEnv = String(env?.SITE_URL ?? '').trim();
  if (fromEnv) return fromEnv;
  return String(site?.url ?? '').trim() || PLACEHOLDER_SITE_URL;
}

// 返回可用于绝对 URL 拼接的 origin（末尾无斜杠）。
export function siteOrigin(value = SITE_URL) {
  if (!isSiteUrlConfigured(value)) return PLACEHOLDER_SITE_URL;
  return String(value).trim().replace(/\/+$/, '');
}

// ---- header / footer 配置 ----

export function siteBrand(site = DEFAULT_SITE) {
  return Object.freeze({ ...site.brand });
}

export function siteNavItems(site = DEFAULT_SITE) {
  return Object.freeze((site.menu ?? []).map((item) => ({
    label: String(item.label ?? ''),
    href: String(item.href ?? '/'),
    enabled: item.enabled !== false,
    external: item.external === true,
  })));
}

export function siteFooter(site = DEFAULT_SITE) {
  const footer = site.footer ?? {};
  return {
    text: String(footer.text ?? ''),
    links: (footer.links ?? []).map((item) => ({
      label: String(item.label ?? ''),
      href: String(item.href ?? ''),
      enabled: item.enabled !== false,
      external: item.external === true,
    })).filter((item) => item.label || item.href),
  };
}

export const SITE_BRAND = siteBrand();
export const NAV_ITEMS = siteNavItems();
export const SITE_FOOTER = siteFooter();

// AI 对话只暴露白名单配置给浏览器；真实密钥必须留在服务端环境变量或用户本机油猴脚本中。
export function siteAiChat(site = DEFAULT_SITE) {
  return normalizeAiChat(site?.aiChat);
}

export const AI_CHAT = siteAiChat();

// 站外地址判定：http(s) 绝对 URL 或显式的 external 标记。
export function isExternalNavItem(item) {
  if (!item) return false;
  if (item.external === true) return true;
  return /^https?:\/\//i.test(String(item.href ?? '').trim());
}

// 当前页高亮：前缀匹配。
export function isNavItemActive(item, pathname) {
  if (!item || isExternalNavItem(item)) return false;
  const href = String(item.href ?? '').trim();
  const path = String(pathname ?? '/');
  if (!href.startsWith('/') || href.startsWith('//')) return false;
  if (href === '/') return path === '/';
  const base = href.replace(/\/+$/, '');
  return path === href || path === base || path.startsWith(`${base}/`);
}
