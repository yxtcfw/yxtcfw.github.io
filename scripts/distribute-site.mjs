#!/usr/bin/env node
// 原地分发：把统一构建产物中的 dist/<id>/ 直接改造成可发布单元。
// 统一站点内的站内链接带 /<id>/ 前缀；分发时重写为仓库根路径 /。
// 注入共享静态资源（dist/_astro 与 dist 根文件），生成本单元 sitemap / robots。
// 不修改 content/。dist/<id>/ 被原地改写；重新 npm run build 即可恢复统一站点。
import fs from 'node:fs';
import path from 'node:path';
import { discoverSites, PROJECT_ROOT } from './discover-sites.mjs';
import { getContentRoutes } from '../src/content-routes.mjs';
import { resolveSiteUrl, siteOrigin } from '../src/site.config.mjs';

const DIST_ROOT = path.join(PROJECT_ROOT, 'dist');

const TEXT_EXTENSIONS = new Set([
  '.html', '.css', '.js', '.mjs', '.json', '.xml', '.txt', '.md',
  '.svg', '.webmanifest', '.yml', '.yaml', '.b64',
]);
// 从 dist 根注入到 dist/<id>/ 时跳过：这些由本单元自己生成或不发布。
// search-index.json 由 buildSearchIndex 按站点裁剪生成，不能注入全站索引再做前缀重写。
const ROOT_INJECT_SKIP = new Set([
  'index.html',
  'sitemap.xml',
  'robots.txt',
  'CNAME',
  '.nojekyll',
  'search-index.json',
]);
// 构建期全站索引位于 dist 根；分发单元各自生成 dist/<id>/search-index.json。
const SEARCH_INDEX = 'search-index.json';

function parseArgs(argv) {
  let siteId = '';
  for (let i = 0; i < argv.length; i += 1) {
    const value = argv[i];
    if (value === '--help' || value === '-h') {
      console.log('用法：node scripts/distribute-site.mjs <site-id>');
      process.exit(0);
    }
    if (!value.startsWith('-') && !siteId) {
      siteId = value;
      continue;
    }
    throw new Error(`未知参数：${value}`);
  }
  if (!siteId) throw new Error('缺少分发单元 id：node scripts/distribute-site.mjs <site-id>');
  return { siteId };
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isTextFile(file) {
  const base = path.basename(file);
  if (base === 'CNAME' || base === '.nojekyll' || base === 'robots.txt') return true;
  return TEXT_EXTENSIONS.has(path.extname(file).toLowerCase());
}

function rewriteText(text, siteId) {
  const prefix = `/${siteId}/`;
  let out = String(text).split(prefix).join('/');
  // 兼容不带结尾斜杠的根链接，例如 href="/hk"。
  out = out.replace(new RegExp(`/${escapeRegExp(siteId)}(?=["'\`\\s)])`, 'g'), '/');
  return out;
}

function assertWithin(root, target) {
  const resolvedRoot = path.resolve(root);
  const resolvedTarget = path.resolve(target);
  if (resolvedTarget !== resolvedRoot && !resolvedTarget.startsWith(`${resolvedRoot}${path.sep}`)) {
    throw new Error(`分发目标越界：${resolvedTarget}`);
  }
}

function collectFiles(root, baseRoot = root, out = []) {
  if (!fs.existsSync(root)) return out;
  for (const name of fs.readdirSync(root).sort()) {
    const full = path.join(root, name);
    const rel = path.relative(baseRoot, full).split(path.sep).join('/');
    const stat = fs.lstatSync(full);
    if (stat.isSymbolicLink()) throw new Error(`拒绝分发符号链接：${rel}`);
    if (stat.isDirectory()) {
      collectFiles(full, baseRoot, out);
      continue;
    }
    if (stat.isFile()) out.push({ full, rel });
  }
  return out;
}

function copyFile(source, target, siteId, rewrite = true) {
  assertWithin(DIST_ROOT, target);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  if (rewrite && isTextFile(source)) {
    fs.writeFileSync(target, rewriteText(fs.readFileSync(source, 'utf8'), siteId), 'utf8');
    return;
  }
  fs.copyFileSync(source, target);
}

function localRouteUrl(route, siteId) {
  const prefix = `/${siteId}`;
  if (route.url === `${prefix}/`) return '/';
  if (route.url.startsWith(`${prefix}/`)) return route.url.slice(prefix.length) || '/';
  return route.url;
}

function buildSitemap(site, siteId) {
  const origin = siteOrigin(resolveSiteUrl({}, site));
  const routes = getContentRoutes().filter((route) => route.url.startsWith(`/${siteId}/`));
  const entries = routes.map((route) => {
    const published = route.meta?.published_at;
    const lastmod = published && !Array.isArray(published)
      ? `\n    <lastmod>${String(published).slice(0, 10)}</lastmod>`
      : '';
    return `  <url>\n    <loc>${origin}${localRouteUrl(route, siteId)}</loc>${lastmod}\n  </url>`;
  });
  return {
    xml: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join('\n')}\n</urlset>\n`,
    count: routes.length,
    origin,
  };
}

function buildRobots(origin) {
  return [
    'User-agent: *',
    'Allow: /',
    '',
    `Sitemap: ${origin}/sitemap.xml`,
    '',
  ].join('\n');
}

// 按站点裁剪全站搜索索引，并把本站条目的 URL 前缀 /<id>/ 去掉。
// 只保留 url 以 /<id>/ 开头的条目（含 /<id>/ 首页本身）；根首页 / 与其他站点页面不进本单元。
function buildSearchIndex(siteId) {
  const source = path.join(DIST_ROOT, SEARCH_INDEX);
  if (!fs.existsSync(source)) throw new Error(`全站搜索索引缺失：${source}`);
  const doc = JSON.parse(fs.readFileSync(source, 'utf8'));
  const items = Array.isArray(doc?.items) ? doc.items : [];
  const prefix = `/${siteId}/`;
  const scoped = items
    .filter((item) => typeof item?.url === 'string' && item.url.startsWith(prefix))
    .map((item) => ({ ...item, url: localRouteUrl({ url: item.url }, siteId) }));
  return { scoped, count: scoped.length };
}

// 注入共享静态资源：dist/_astro -> dist/<id>/_astro，dist 根静态文件 -> dist/<id>/。
// 注入的文本文件同样做前缀重写，确保 css/js 中若含统一站点链接也一并改掉。
function injectSharedAssets(target, siteId) {
  const astroSource = path.join(DIST_ROOT, '_astro');
  if (!fs.existsSync(astroSource)) {
    throw new Error(`统一构建产物缺失静态资源目录：${astroSource}`);
  }
  for (const item of collectFiles(astroSource)) {
    copyFile(item.full, path.join(target, '_astro', item.rel), siteId);
  }
  let injected = 0;
  for (const entry of fs.readdirSync(DIST_ROOT, { withFileTypes: true })) {
    if (!entry.isFile() || ROOT_INJECT_SKIP.has(entry.name)) continue;
    copyFile(path.join(DIST_ROOT, entry.name), path.join(target, entry.name), siteId);
    injected += 1;
  }
  return injected;
}

// 原地重写 dist/<id>/ 下所有文本文件；返回实际改动的文件数。
function rewriteInPlace(target, siteId) {
  let changed = 0;
  for (const item of collectFiles(target)) {
    if (!isTextFile(item.full)) continue;
    const original = fs.readFileSync(item.full, 'utf8');
    const rewritten = rewriteText(original, siteId);
    if (rewritten !== original) {
      fs.writeFileSync(item.full, rewritten, 'utf8');
      changed += 1;
    }
  }
  return changed;
}

function verify(target, site, siteId) {
  const requiredFiles = [
    'index.html',
    '404.html',
    'h5/flowcard.html',
    'h5/menu.json',
    'search-index.json',
    'sitemap.xml',
    'robots.txt',
    'CNAME',
    '.nojekyll',
  ];
  for (const rel of requiredFiles) {
    const file = path.join(target, rel);
    if (!fs.existsSync(file)) throw new Error(`分发产物缺失：dist/${site.id}/${rel}`);
  }
  if (!fs.existsSync(path.join(target, '_astro'))) {
    throw new Error(`分发产物缺失静态资源目录：dist/${site.id}/_astro/`);
  }

  const stale = [];
  for (const item of collectFiles(target)) {
    if (!isTextFile(item.full)) continue;
    if (rewriteText(fs.readFileSync(item.full, 'utf8'), siteId).includes(`/${siteId}/`)) {
      stale.push(item.rel);
    }
  }
  if (stale.length) throw new Error(`分发产物仍有统一站点前缀：${stale.slice(0, 5).join(', ')}`);

  const sitemap = fs.readFileSync(path.join(target, 'sitemap.xml'), 'utf8');
  if (sitemap.includes(`/${siteId}/`)) throw new Error('sitemap.xml 仍有分发前缀');
  if (sitemap.includes('/h5/')) throw new Error('sitemap.xml 不应包含 H5 落地页');

  const searchIndex = JSON.parse(fs.readFileSync(path.join(target, SEARCH_INDEX), 'utf8'));
  if (!Array.isArray(searchIndex?.items)) throw new Error('search-index.json 结构非法');
  if (searchIndex.items.some((item) => String(item?.url || '').includes(`/${siteId}/`))) {
    throw new Error('search-index.json 仍有分发前缀');
  }

  const cname = fs.readFileSync(path.join(target, 'CNAME'), 'utf8').trim();
  if (cname !== String(site.cname || '').trim()) {
    throw new Error(`CNAME 不一致：期望 ${site.cname || '(空)'}，实际 ${cname || '(空)'}`);
  }
}

function main() {
  const { siteId } = parseArgs(process.argv.slice(2));
  const site = discoverSites().find((item) => item.id === siteId);
  if (!site) throw new Error(`未知分发单元：${siteId}`);

  const target = path.join(DIST_ROOT, siteId);
  assertWithin(DIST_ROOT, target);
  if (!fs.existsSync(target)) throw new Error(`统一构建产物不存在：${target}`);

  // 清空上次分发生成的 _astro，避免多轮分发残留旧哈希资源。
  fs.rmSync(path.join(target, '_astro'), { recursive: true, force: true });

  const injected = injectSharedAssets(target, siteId);
  const rewritten = rewriteInPlace(target, siteId);

  const searchIndex = buildSearchIndex(siteId);
  fs.writeFileSync(path.join(target, SEARCH_INDEX), JSON.stringify({ items: searchIndex.scoped }), 'utf8');

  const sitemap = buildSitemap(site, siteId);
  fs.writeFileSync(path.join(target, 'sitemap.xml'), sitemap.xml, 'utf8');
  fs.writeFileSync(path.join(target, 'robots.txt'), buildRobots(sitemap.origin), 'utf8');
  if (!fs.existsSync(path.join(target, 'CNAME'))) {
    fs.writeFileSync(path.join(target, 'CNAME'), `${site.cname}\n`, 'utf8');
  }
  fs.writeFileSync(path.join(target, '.nojekyll'), '', 'utf8');

  verify(target, site, siteId);
  console.log(`[distribute] ${siteId}: dist/${siteId} 已原地改造为可发布单元`);
  console.log(`[distribute] injected_root=${injected} rewritten=${rewritten} sitemap_urls=${sitemap.count} search_items=${searchIndex.count} origin=${sitemap.origin}`);
  console.log(`[distribute] check=ok`);
}

try {
  main();
} catch (error) {
  console.error(`[distribute] ${error.message}`);
  process.exit(1);
}
