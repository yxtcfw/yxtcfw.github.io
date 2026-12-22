// 统一站点配置加载器。
// content/ 是一个完整站点的内容根；content/<id>/ 是该统一站点内的分发单元。
// 构建期不再依赖 SITE_ID：页面按 pathname 的一级文件夹读取 site.config.json。
// 零网络、零写回；只读取构建期配置。
import fs from 'node:fs';
import path from 'node:path';
import { PROJECT_ROOT } from './project-root.mjs';

export const CONTENT_ROOT = path.join(PROJECT_ROOT, 'content');
export const SITE_CONFIG_NAME = 'site.config.json';
export const ROOT_SITE_ID = 'root';

// 分发单元 id 只接受安全段，拒绝越界（../）、空段与大小写歧义。
export function normalizeSiteId(value) {
  const id = String(value ?? '').trim();
  return /^[a-z0-9][a-z0-9-]*$/.test(id) ? id : '';
}

export function siteConfigPath(siteId = ROOT_SITE_ID) {
  const id = normalizeSiteId(siteId);
  if (!id) throw new Error(`站点 id 非法：${siteId}`);
  if (id === ROOT_SITE_ID) return path.join(CONTENT_ROOT, SITE_CONFIG_NAME);
  return path.join(CONTENT_ROOT, id, SITE_CONFIG_NAME);
}

export function siteContentDir(siteId = ROOT_SITE_ID) {
  const id = normalizeSiteId(siteId);
  if (!id) throw new Error(`站点 id 非法：${siteId}`);
  return id === ROOT_SITE_ID ? CONTENT_ROOT : path.join(CONTENT_ROOT, id);
}

function normalizeLinks(value) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => ({
    label: String(item?.label ?? ''),
    href: String(item?.href ?? ''),
    enabled: item?.enabled !== false,
    external: item?.external === true,
  })).filter((item) => item.label || item.href);
}

function normalizeFooter(value, name) {
  const footer = value && typeof value === 'object' ? value : {};
  return {
    text: String(footer.text ?? `内容来自 ${name} 的公开整理，办理条件以官方下单页为准`),
    links: normalizeLinks(footer.links),
  };
}

// AI 对话配置只保存非敏感字段；apiKey / token / secret 等严禁进入静态产物。
// 白名单之外一律丢弃，命中敏感字段名直接构建期失败，避免误配置被带进公开仓库。
const AI_CHAT_MODES = new Set(['auto', 'bridge', 'proxy', 'local']);
const AI_CHAT_FORBIDDEN = new Set(['apikey', 'token', 'secret', 'authorization', 'accesstoken', 'accesskey', 'password', 'credential']);

function safeAiEndpoint(value) {
  const endpoint = String(value ?? '').trim() || '/api/chat';
  // 同源相对路径优先；绝对地址只允许 https，http 仅放行本机开发端口。
  if (/^\/(?!\/)/.test(endpoint)) return endpoint;
  if (/^https:\/\//i.test(endpoint)) return endpoint;
  if (/^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(?:[/?#]|$)/i.test(endpoint)) return endpoint;
  throw new Error(`aiChat.endpoint 必须使用同源相对路径或 https 地址：${endpoint}`);
}

export function normalizeAiChat(value, name = 'site.config.json') {
  if (value === undefined || value === null) {
    return Object.freeze({
      enabled: false,
      mode: 'auto',
      provider: 'openai-compatible',
      endpoint: '/api/chat',
      model: '',
      stream: false,
      systemPrompt: '',
      timeoutMs: 30000,
    });
  }
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`站点配置 aiChat 必须是对象：${name}`);
  }
  const forbidden = Object.keys(value).find((key) => AI_CHAT_FORBIDDEN.has(key.toLowerCase()));
  if (forbidden) throw new Error(`站点配置 aiChat 禁止保存密钥字段 ${forbidden}：${name}`);

  const mode = String(value.mode ?? 'auto').trim().toLowerCase();
  const timeout = Number(value.timeoutMs);
  return Object.freeze({
    enabled: value.enabled === true,
    mode: AI_CHAT_MODES.has(mode) ? mode : 'auto',
    provider: String(value.provider ?? 'openai-compatible').trim() || 'openai-compatible',
    endpoint: safeAiEndpoint(value.endpoint),
    model: String(value.model ?? '').trim(),
    stream: value.stream === true,
    systemPrompt: String(value.systemPrompt ?? '').trim(),
    timeoutMs: Number.isFinite(timeout) ? Math.min(120000, Math.max(1000, Math.round(timeout))) : 30000,
  });
}

function readConfig(file, requestedId) {
  if (!fs.existsSync(file)) throw new Error(`缺少站点配置：${file}`);
  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`站点配置解析失败：${file}：${error.message}`);
  }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    throw new Error(`站点配置必须是对象：${file}`);
  }

  const configId = normalizeSiteId(doc.id);
  if (configId && configId !== requestedId) {
    throw new Error(`站点配置 id 与请求 id 不一致：${file} 中为 ${doc.id}，请求 ${requestedId}`);
  }

  const id = requestedId;
  const name = String(doc.name ?? id);
  return {
    id,
    name,
    description: String(doc.description ?? ''),
    url: String(doc.url ?? ''),
    base: String(doc.base ?? '/'),
    lang: String(doc.lang ?? 'zh-CN'),
    repo: String(doc.repo ?? ''),
    branch: String(doc.branch ?? 'gh-pages').trim() || 'gh-pages',
    previewPort: Number.isInteger(doc.previewPort) ? doc.previewPort : undefined,
    cname: String(doc.cname ?? ''),
    brand: doc.brand && typeof doc.brand === 'object'
      ? {
        label: String(doc.brand.label ?? name),
        href: String(doc.brand.href ?? '/'),
        external: doc.brand.external === true,
      }
      : { label: name, href: '/', external: false },
    menu: normalizeLinks(doc.menu),
    footer: normalizeFooter(doc.footer, name),
    h5: Array.isArray(doc.h5) ? doc.h5.map(String) : [],
    seo: doc.seo && typeof doc.seo === 'object' ? doc.seo : {},
    aiChat: normalizeAiChat(doc.aiChat, file),
    configFile: file,
  };
}

export function loadSiteConfig(siteId = ROOT_SITE_ID) {
  const requested = normalizeSiteId(siteId) || ROOT_SITE_ID;
  return readConfig(siteConfigPath(requested), requested);
}

// URL 一级文件夹决定配置；未知路径回退统一站点根配置。
export function getSiteIdForPath(pathname) {
  const first = String(pathname ?? '/')
    .split(/[?#]/, 1)[0]
    .replace(/^\/+/, '')
    .split('/')[0];
  if (normalizeSiteId(first) && fs.existsSync(path.join(CONTENT_ROOT, first, SITE_CONFIG_NAME))) {
    return first;
  }
  return ROOT_SITE_ID;
}

export function getSiteConfigForPath(pathname) {
  return loadSiteConfig(getSiteIdForPath(pathname));
}

export const DEFAULT_SITE_ID = ROOT_SITE_ID;
export const DEFAULT_SITE = loadSiteConfig(ROOT_SITE_ID);
