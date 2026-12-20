// 正文 H1/H2/H3 锚点真源：搜索索引与页面导览共用同一套标题解析、slug 去重与摘要口径。
// 复用 rehype-article-sections.mjs 的 uniqueSlug，保证索引 id 与正文 HTML id 完全一致。
import fs from 'node:fs';
import { parseContentFrontMatter } from './content-routes.mjs';
import { parseCardTitle } from './card-markup.mjs';
import { uniqueSlug } from './rehype-article-sections.mjs';

const HEADING_PATTERN = /^\s*(#{1,3})\s+(.+?)\s*#*\s*$/;
const FENCE_PATTERN = /^\s*(```|~~~)/;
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

export function getContentSections(route) {
  if (!route?.file) return [];
  const { body } = parseContentFrontMatter(fs.readFileSync(route.file, 'utf8'));
  const lines = String(body ?? '').split(/\r?\n/);
  const headings = [];
  let inFence = false;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (FENCE_PATTERN.test(line)) { inFence = !inFence; continue; }
    if (inFence) continue;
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
    const text = plainText(lines.slice(heading.index + 1, next).join('\n')).slice(0, MAX_SECTION_TEXT);
    return { id, title: heading.label, text, level: heading.level };
  });
}
