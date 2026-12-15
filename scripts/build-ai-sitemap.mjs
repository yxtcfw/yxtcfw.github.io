#!/usr/bin/env node
// AI 站点地图构建器：从 content 路由真源生成机器可读知识入口。
// 产物：llms.txt / llms-full.txt / ai-index.json / ai-prompt.txt / 逐页 index.md。
// 纪律：零网络、零写回；只写 dist（或 --out 指定目录），不修改 content/ 与 data/。

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getContentRoutes, parseContentFrontMatter } from '../src/content-routes.mjs';
import { parseCardTitle } from '../src/card-markup.mjs';
import {
  SITE_NAME,
  SITE_DESCRIPTION,
  SITE_LANG,
  resolveSiteUrl,
  siteOrigin,
} from '../src/site.config.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(HERE, '..');

const PLATFORM_ORDER = ['flowcard', 'haoka87', 'haomifi', 'kakatx', 'lm3', 'xv1'];

function parseArgs(argv) {
  const args = { out: path.join(PROJECT_ROOT, 'dist'), check: false };
  for (let i = 0; i < argv.length; i += 1) {
    const value = argv[i];
    if (value === '--out' && argv[i + 1]) {
      args.out = path.resolve(argv[i + 1]);
      i += 1;
    } else if (value === '--check') {
      args.check = true;
    } else if (value === '--help' || value === '-h') {
      console.log('用法：node scripts/build-ai-sitemap.mjs [--out dist] [--check]');
      process.exit(0);
    }
  }
  return args;
}

function oneLine(value, fallback = '') {
  return String(value ?? '').replace(/\s+/g, ' ').trim() || fallback;
}

function escapeLinkText(value) {
  return oneLine(value).replace(/[\[\]]/g, '');
}

function stripMacros(body) {
  return String(body ?? '')
    .split(/\r?\n/)
    .filter((line) => !/^\s*\{%[\s\S]*?%\}\s*$/.test(line))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function stripLeadingH1(body) {
  return String(body ?? '').replace(/^\s*#\s+.+?\s*\n+/, '').trim();
}

// 裸图语法 `!(url)` 是站内的标题背景写法，不属于通用 Markdown；
// 喂给 AI 知识库前统一还原成标准图片语法，避免标题文字里混入 URL 标记。
function normalizeTitleImages(body) {
  return String(body ?? '')
    .split(/\r?\n/)
    .map((line) => {
      const match = line.match(/^(\s*)(#{1,6})\s+(.+?)\s*$/);
      if (!match) return line;
      const parsed = parseCardTitle(match[3]);
      if (!parsed.background) return line;
      const image = `![${parsed.alt || ''}](${parsed.background.src})`;
      let title = image;
      if (parsed.kind === 'linkedImage' && parsed.href) {
        title = `[${image}](${parsed.href})`;
      } else if (parsed.label) {
        const text = parsed.kind === 'link' && parsed.href
          ? `[${parsed.label}](${parsed.href})`
          : parsed.label;
        title = `${text} ${image}`;
      }
      return `${match[1]}${match[2]} ${title}`.trimEnd();
    })
    .join('\n');
}

function readRoute(route) {
  const raw = fs.readFileSync(route.file, 'utf8');
  const { meta, body } = parseContentFrontMatter(raw);
  return { meta, rawBody: body, body: stripMacros(normalizeTitleImages(body)) };
}

function routePublishedAt(route, meta) {
  const raw = meta?.published_at ?? route.meta?.published_at ?? '';
  const text = String(raw ?? '').trim();
  return text ? text.slice(0, 10) : '';
}

function routeTags(route, meta) {
  const tags = meta?.tags ?? route.meta?.tags ?? [];
  return Array.isArray(tags) ? tags.map((tag) => String(tag).trim()).filter(Boolean) : [];
}

function markdownUrlFor(url) {
  if (url === '/') return '/index.md';
  return `${String(url).replace(/\/+$/, '')}/index.md`;
}

function routeDescription(route, parsed) {
  // 与页面 description 同源：有正文 H1 时取 H1 首卡导语，无 H1 时取 frontmatter summary。
  const direct = oneLine(route?.summary ?? parsed.meta?.summary ?? route.meta?.summary);
  if (direct) return direct;
  const fallback = stripLeadingH1(parsed.body)
    .split(/\n{2,}/)
    .map((paragraph) => oneLine(paragraph))
    .find((paragraph) => paragraph && !paragraph.startsWith('#') && !paragraph.startsWith('|'));
  return fallback || '号卡同创助手内容页。';
}

const LABEL_OVERRIDES = new Map([
  ['/', '站点总览'],
  ['/flowcard/overview/', '172号卡 套餐综述'],
  ['/haoka87/overview/', '翼卡云 套餐综述'],
  ['/haomifi/overview/', '号易 套餐综述'],
  ['/kakatx/overview/', '共创号卡 套餐综述'],
  ['/lm3/overview/', '卡业联盟 套餐综述'],
  ['/xv1/overview/', '浩卡联盟 套餐综述'],
]);

const DESCRIPTION_OVERRIDES = new Map([
  ['/', '查站点定位、数据口径与全站统计来源。'],
  ['/districe/', '读地区选卡分析、套餐横向比较与办理避坑提示。'],
  ['/nav/', '查六个办理平台的入口与平台差异。'],
  ['/regions/', '按省级地区查找套餐；标题地区不是可办地区证据。'],
  ['/operators/', '按移动、联通、电信、广电筛选套餐。'],
  ['/tiers/', '按 19/29/39/49 元档与包年卡比较套餐。'],
  ['/flowcard/', '查 172 号卡全部套餐、月租与通用流量对比、官方办理入口。'],
  ['/flowcard/overview/', '查 172 号卡 60 条套餐的运营商、月租、流量综述与口径陷阱。'],
  ['/haoka87/', '查翼卡云全部套餐、月租与通用流量对比、官方办理入口。'],
  ['/haoka87/overview/', '查翼卡云 40 条套餐的运营商、月租、流量与合约期综述。'],
  ['/haomifi/', '查号易全部套餐、月租与通用流量对比、官方办理入口。'],
  ['/haomifi/overview/', '查号易 12 条套餐的运营商、月租与流量综述。'],
  ['/kakatx/', '查共创号卡全部套餐、月租与通用流量对比、官方办理入口。'],
  ['/kakatx/overview/', '查共创号卡 10 条套餐的运营商、月租与流量综述。'],
  ['/lm3/', '查卡业联盟全部套餐、月租与通用流量对比、官方办理入口。'],
  ['/lm3/overview/', '查卡业联盟 120 条套餐的运营商、月租与流量综述。'],
  ['/xv1/', '查浩卡联盟全部套餐、月租与通用流量对比、官方办理入口。'],
  ['/xv1/overview/', '查浩卡联盟 80 条套餐的运营商、月租与流量综述。'],
  ['/districe/hebei-flowcard-20261209/', '查河北可办套餐筛选结果、月租/流量/年龄横向比较与避坑提示。'],
]);

function linkLine(target, label, description) {
  const desc = description ? `：${escapeLinkText(description)}` : '';
  return `- [${escapeLinkText(label)}](${target})${desc}`;
}

function routeLinkLine(url, label, description) {
  return linkLine(markdownUrlFor(url).replace(/^\/+/, ''), label, description);
}

function buildLlmsTxt(routes, origin) {
  const byUrl = new Map(routes.map((route) => [route.url, route]));
  const describe = (url) => {
    if (DESCRIPTION_OVERRIDES.has(url)) return DESCRIPTION_OVERRIDES.get(url);
    const route = byUrl.get(url);
    return route ? routeDescription(route, readRoute(route)) : '';
  };
  const label = (url, fallback) => LABEL_OVERRIDES.get(url) || byUrl.get(url)?.title || fallback;
  const platformLinks = [];
  for (const id of PLATFORM_ORDER) {
    platformLinks.push([`/${id}/`, label(`/${id}/`, id)]);
    const overview = `/${id}/overview/`;
    if (byUrl.has(overview)) platformLinks.push([overview, label(overview, `${id} 综述`)]);
  }

  const lines = [
    `# ${SITE_NAME}`,
    '',
    `> ${SITE_DESCRIPTION}。本站整理六平台流量卡套餐、地区 / 运营商 / 月租分类页与办理前口径说明。`,
    '',
    `Base URL: ${origin}/`,
    '',
    '本文件是站点导读，用于让 AI 快速定位所需页面。链接优先指向同路径 Markdown 镜像；需要完整语料时读取 `llms-full.txt`，需要结构化索引时读取 `ai-index.json`。引用时保留页面 URL 与发布日期；资费、地区、年龄与办理条件以官方下单页实时校验为准。H5 落地页不收录，正文中的 `/h5/` 链接仅作办理入口。',
    '',
    '## 站点入口',
    routeLinkLine('/', label('/', '首页'), describe('/')),
    routeLinkLine('/districe/', label('/districe/', '文章'), describe('/districe/')),
    routeLinkLine('/nav/', label('/nav/', '平台目录'), describe('/nav/')),
    routeLinkLine('/regions/', label('/regions/', '地区分类'), describe('/regions/')),
    routeLinkLine('/operators/', label('/operators/', '运营商分类'), describe('/operators/')),
    routeLinkLine('/tiers/', label('/tiers/', '月租档位分类'), describe('/tiers/')),
    '',
    '## 平台目录',
    ...platformLinks.map(([url, text]) => routeLinkLine(url, text, describe(url))),
    '',
    '## 重点文章',
    routeLinkLine('/districe/hebei-flowcard-20261209/', label('/districe/hebei-flowcard-20261209/', '河北 172 号卡套餐整理'), describe('/districe/hebei-flowcard-20261209/')),
    '',
    '## 全量入口',
    linkLine('llms-full.txt', 'AI 知识库全文', '仅在需要完整语料时读取；全部页面正文合并的可读 Markdown。'),
    linkLine('ai-index.json', '结构化索引', '标题、摘要、URL、Markdown 路径、发布日期与标签。'),
    linkLine('ai-prompt.txt', '可复制 Prompt', '给任意 AI 网站直接调用本站知识库的最短指令。'),
    '',
    `全部 ${routes.length} 个页面的逐条入口见 \`ai-index.json\`；单页 Markdown 见各页面同路径 \`index.md\`。`,
    '标题标称与结构化字段口径不同时，正文会单独说明；不要按标题标称值估算通用可用量。',
    '',
  ];
  return lines.join('\n');
}

function buildLlmsFullTxt(routes, origin) {
  const lines = [
    `# ${SITE_NAME} AI 知识库全文`,
    '',
    `> 站点：${origin}/`,
    `> 语言：${SITE_LANG}`,
    `> 页面数：${routes.length}`,
    '> 说明：本文件由 content 路由真源构建期生成，按页面 URL 排序。每页正文为去掉页面壳与模板宏的 Markdown；引用时请保留 URL 与发布日期。',
    '',
  ];
  for (const route of routes) {
    const parsed = readRoute(route);
    const published = routePublishedAt(route, parsed.meta);
    const summary = routeDescription(route, parsed);
    lines.push(`## ${route.title}`, '');
    lines.push(`- URL: ${origin}${route.url}`);
    lines.push(`- Markdown: ${origin}${markdownUrlFor(route.url)}`);
    if (published) lines.push(`- 发布日期: ${published}`);
    if (summary) lines.push(`- 摘要: ${escapeLinkText(summary)}`);
    lines.push('', stripLeadingH1(parsed.body) || '（本页无正文）', '');
  }
  return `${lines.join('\n').trim()}\n`;
}

function buildAiIndex(routes, origin) {
  const items = routes.map((route) => {
    const parsed = readRoute(route);
    return {
      url: route.url,
      absoluteUrl: `${origin}${route.url}`,
      markdownUrl: markdownUrlFor(route.url),
      title: route.title,
      summary: routeDescription(route, parsed),
      kind: route.kind,
      collection: route.collection,
      publishedAt: routePublishedAt(route, parsed.meta),
      tags: routeTags(route, parsed.meta),
    };
  });
  return {
    schema: 'ai-site-index/v1',
    generatedAt: new Date().toISOString(),
    site: {
      name: SITE_NAME,
      origin,
      description: SITE_DESCRIPTION,
      language: SITE_LANG,
    },
    entrypoints: {
      llms: '/llms.txt',
      llmsFull: '/llms-full.txt',
      index: '/ai-index.json',
      prompt: '/ai-prompt.txt',
      markdownPattern: '/<页面路径>/index.md',
    },
    counts: {
      routes: items.length,
      lists: items.filter((item) => item.kind === 'list').length,
      pages: items.filter((item) => item.kind === 'entry').length,
      platforms: PLATFORM_ORDER.length,
    },
    routes: items,
  };
}

function buildAiPrompt(origin) {
  return [
    `请读取 ${origin}/llms.txt 了解 ${SITE_NAME}（${origin}/）的站点结构与重点页面；`,
    `需要完整知识库时读取 ${origin}/llms-full.txt，需要结构化索引时读取 ${origin}/ai-index.json，需要单页干净正文时读取对应页面的 index.md。`,
    '回答时请引用页面 URL 与发布日期；资费、地区、年龄与办理条件以官方下单页实时校验为准；不要引用 H5 落地页，不要编造未标注字段。',
    '',
  ].join('\n');
}

function writeFile(target, content) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content, 'utf8');
  return fs.statSync(target).size;
}

function verify(outDir, routes) {
  const required = ['llms.txt', 'llms-full.txt', 'ai-index.json', 'ai-prompt.txt'];
  for (const name of required) {
    const file = path.join(outDir, name);
    if (!fs.existsSync(file) || fs.statSync(file).size === 0) {
      throw new Error(`AI 站点地图产物缺失或为空：${file}`);
    }
  }
  for (const route of routes) {
    const relative = route.url === '/' ? 'index.md' : `${route.url.replace(/^\/+|\/+$/g, '')}/index.md`;
    const file = path.join(outDir, relative);
    if (!fs.existsSync(file)) throw new Error(`Markdown 镜像缺失：${file}`);
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const resolved = resolveSiteUrl(process.env);
  const origin = siteOrigin(resolved);
  const routes = getContentRoutes();

  const sizes = {
    llms: writeFile(path.join(args.out, 'llms.txt'), buildLlmsTxt(routes, origin)),
    llmsFull: writeFile(path.join(args.out, 'llms-full.txt'), buildLlmsFullTxt(routes, origin)),
    aiIndex: writeFile(path.join(args.out, 'ai-index.json'), `${JSON.stringify(buildAiIndex(routes, origin), null, 2)}\n`),
    aiPrompt: writeFile(path.join(args.out, 'ai-prompt.txt'), buildAiPrompt(origin)),
  };

  for (const route of routes) {
    const parsed = readRoute(route);
    const relative = route.url === '/' ? 'index.md' : `${route.url.replace(/^\/+|\/+$/g, '')}/index.md`;
    writeFile(path.join(args.out, relative), `${parsed.body || '（本页无正文）'}\n`);
  }

  if (args.check) verify(args.out, routes);

  console.log(`[ai-sitemap] origin=${origin}`);
  console.log(`[ai-sitemap] routes=${routes.length}`);
  console.log(`[ai-sitemap] llms.txt=${sizes.llms}B llms-full.txt=${sizes.llmsFull}B ai-index.json=${sizes.aiIndex}B ai-prompt.txt=${sizes.aiPrompt}B`);
  console.log(`[ai-sitemap] markdown mirrors=${routes.length}`);
  if (args.check) console.log('[ai-sitemap] check=ok');
}

main();
