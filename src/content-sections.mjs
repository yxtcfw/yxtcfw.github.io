// 正文 H1/H2/H3 与列表插槽条目标题锚点真源：搜索索引与页面导览共用同一套标题解析、
// slug 去重与摘要口径。复用 rehype-article-sections.mjs 的 uniqueSlug，保证索引 id 与正文 HTML id 完全一致。
import fs from 'node:fs';
import { cardTitleWithHeroImage, contentCollections, contentEntries, parseContentFrontMatter } from './content-routes.mjs';
import { parseCardTitle } from './card-markup.mjs';
import { uniqueSlug } from './rehype-article-sections.mjs';

const HEADING_PATTERN = /^\s*(#{1,3})\s+(.+?)\s*#*\s*$/;
const FENCE_PATTERN = /^\s*(```|~~~)/;
const SLOT_PATTERN = /^\s*\{%\s*(lists|pages)\s*\/\s*%\}\s*$/;
const MAX_SECTION_TEXT = 200;

// 章节正文只保留可读文本，避免 Markdown 标记影响关键词匹配与气泡展示。
function plainText(source) {
  return String(source ?? '')
    .replace(/\|!\[([^\]]*)\]\([^)]+\)\|/g, '$1 ')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1 ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_`~>]/g, ' ')
    .replace(/\|/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// 插槽展开的条目与 rehype-list-insert.mjs 同源：pages=当前目录非 index.md，lists=直接下级 index.md。
// 标题口径与 renderCard 一致，保证导览 id 与插入条目 H1 的 DOM id 完全相同。
function slotEntryTitles(name, collection) {
  const items = name === 'pages'
    ? contentEntries(collection)
    : contentCollections(collection);
  return items.map((entry) => {
    const cardTitle = cardTitleWithHeroImage(entry);
    const parsed = parseCardTitle(cardTitle);
    const label = parsed.label || parsed.alt || cardTitle || '未命名条目';
    return { label: String(label).trim(), text: String(entry.summary || '').trim() || '暂无摘要' };
  });
}

export function getContentSections(route) {
  if (!route?.file) return [];
  const { body } = parseContentFrontMatter(fs.readFileSync(route.file, 'utf8'));
  const lines = String(body ?? '').split(/\r?\n/);
  const collection = String(route.collection ?? '').replace(/\/+$/, '');
  // headings 按文档顺序混合正文 H1/H2/H3 与插槽展开的一级条目标题，
  // 与 rehype-article-sections.mjs 的 events 顺序一致，共用同一个 seen 序列。
  const headings = [];
  let inFence = false;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (FENCE_PATTERN.test(line)) { inFence = !inFence; continue; }
    if (inFence) continue;
    const slot = line.match(SLOT_PATTERN);
    if (slot) {
      for (const entry of slotEntryTitles(slot[1], collection)) {
        headings.push({ index, label: entry.label, level: 1, text: entry.text });
      }
      continue;
    }
    const match = line.match(HEADING_PATTERN);
    if (!match) continue;
    const level = match[1].length;
    const label = parseCardTitle(match[2]).label.trim();
    headings.push({ index, label, level });
  }

  const seen = new Set();
  return headings.map((heading, position) => {
    const id = uniqueSlug(heading.label, seen);
    const next = headings[position + 1]?.index ?? lines.length;
    const text = heading.text ?? plainText(lines.slice(heading.index + 1, next).join('\n')).slice(0, MAX_SECTION_TEXT);
    return { id, title: heading.label, text, level: heading.level };
  });
}
