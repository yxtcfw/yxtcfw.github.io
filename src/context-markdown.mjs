// 统一 Markdown 文章真源。
// 页面上下文、浏览器复制、文件导出与 Skill 输出共用同一份契约：
// 七字段 frontmatter + 正常正文；用户对话写 H1（可以有多个），AI 回复写正文。
// 这里只做确定性文本处理，不访问网络、不读取浏览器配置，也不写入任何密钥。

const SENSITIVE_KEY = '(?:apiKey|authorization|accessToken|accessKey|password|credential|secret|token)';
const METADATA_FIELDS = ['title', 'summary', 'category', 'tags', 'keywords', 'date', 'author'];

// 统一清洗：去掉密钥形状、浏览器配置键与所有 URL 查询参数。
// 页面原文里的 agentid / promoCode 等推广参数不进入 AI 上下文或导出文件。
export function sanitizeContextText(value) {
  let text = String(value ?? '');
  text = text.replace(new RegExp(`^\\s*${SENSITIVE_KEY}\\s*[:=]\\s*[^\\n]*`, 'gim'), '[已移除]');
  text = text.replace(/(Bearer\s+)[^\s,;]+/gi, '$1[已移除]');
  text = text.replace(/kb-ai-chat-config-v1/gi, '[已移除]');
  text = text.replace(/(https?:\/\/[^\s)>]+)\?[^\s)>]+/g, '$1');
  text = text.replace(/([?&])(?:token|agent_id|agentid|promoCode|code)=[^&#\s)\]]+/gi, '');
  text = text.replace(/[?&]+(?=$|[#\s)\]])/g, '');
  return text.trim();
}

function yamlString(value) {
  return JSON.stringify(sanitizeContextText(value));
}

function joinList(value) {
  return Array.isArray(value)
    ? value.map((item) => sanitizeContextText(item)).filter(Boolean)
    : [];
}

// 解析已有 MD 的七字段，兼容行内 JSON 数组与 YAML 块数组。
// 仅用于补齐 route 缺失的元数据，不引入额外字段。
function parseArticleFields(markdown) {
  const text = String(markdown ?? '').replace(/^\uFEFF/, '');
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) return {};
  const fields = {};
  let listKey = '';
  for (const line of match[1].split(/\r?\n/)) {
    const listItem = line.match(/^\s+-\s+(.*)$/);
    if (listItem && listKey) {
      const item = String(listItem[1] || '').trim().replace(/^["']|["']$/g, '');
      if (item) fields[listKey].push(item);
      continue;
    }
    const pair = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    if (!pair) continue;
    const key = pair[1];
    if (!METADATA_FIELDS.includes(key)) {
      listKey = '';
      continue;
    }
    const raw = String(pair[2] || '').trim();
    listKey = '';
    if (!raw) {
      fields[key] = [];
      listKey = key;
      continue;
    }
    if (raw.startsWith('[')) {
      try {
        const parsed = JSON.parse(raw);
        fields[key] = Array.isArray(parsed) ? parsed.map((item) => String(item).trim()).filter(Boolean) : raw;
        continue;
      } catch (error) { /* 退化成普通字符串 */ }
    }
    fields[key] = raw.replace(/^["']|["']$/g, '');
  }
  return fields;
}

function mergeArticleFields(route = {}, fallback = {}) {
  const fields = {};
  METADATA_FIELDS.forEach((key) => {
    const value = route?.[key] ?? fallback[key] ?? '';
    fields[key] = Array.isArray(value) ? joinList(value) : sanitizeContextText(value);
  });
  return fields;
}

export function buildArticleFrontmatter(route = {}, fallback = {}) {
  const fields = mergeArticleFields(route, fallback);
  return [
    '---',
    `title: ${yamlString(fields.title)}`,
    `summary: ${yamlString(fields.summary)}`,
    `category: ${yamlString(fields.category)}`,
    `tags: ${JSON.stringify(fields.tags)}`,
    `keywords: ${JSON.stringify(fields.keywords)}`,
    `date: ${yamlString(fields.date)}`,
    `author: ${yamlString(fields.author)}`,
    '---',
  ].join('\n');
}

function stripFrontmatter(value) {
  return String(value ?? '')
    .replace(/^\uFEFF/, '')
    .trim()
    .replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '')
    .trim();
}

// 页面原文本身就是一篇正常 Markdown 文章：七字段 frontmatter + 正文。
export function buildPageMarkdown(route) {
  const body = sanitizeContextText(route?.rawBody || '');
  const frontmatter = buildArticleFrontmatter(route);
  return [frontmatter, '', body].join('\n').trim();
}

// 供构建期写入 data-chat-page-context，也供浏览器端复制与导出复用。
export function buildPageContext(route) {
  return buildPageMarkdown(route);
}

function headingText(value) {
  return sanitizeContextText(value)
    .replace(/^#{1,6}\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// 导出文件 = 同一篇正常文章：页面原文 + 本次浏览器会话新增问答。
// 用户对话追加为 H1；AI 回复追加为正文；不输出页面内容/新对话包裹层、密钥或浏览器配置。
export function buildCombinedMarkdown({ route = {}, pageContext = '', conversationLog = [] } = {}) {
  const article = String(pageContext || '');
  const fallbackFields = parseArticleFields(article);
  const articleBody = sanitizeContextText(stripFrontmatter(article));
  const body = articleBody || sanitizeContextText(route?.rawBody || '');
  const frontmatter = buildArticleFrontmatter(route, fallbackFields);
  const output = body ? [frontmatter, '', body] : [frontmatter];

  const entries = Array.isArray(conversationLog)
    ? conversationLog.filter((entry) => entry && (entry.role === 'user' || entry.role === 'assistant'))
    : [];

  entries.forEach((entry) => {
    const text = sanitizeContextText(entry.text || '');
    if (!text) return;
    if (entry.role === 'user') {
      const heading = headingText(text);
      if (heading) output.push(`# ${heading}`, '');
      return;
    }
    output.push(text, '');
    const sources = Array.isArray(entry.sources) ? entry.sources : [];
    if (sources.length) {
      output.push('参考来源：', '');
      sources.forEach((source) => {
        const label = sanitizeContextText(source?.title || source?.url || '');
        const url = sanitizeContextText(source?.url || '');
        if (label) output.push(`- ${label}${url ? `（${url}）` : ''}`);
      });
      output.push('');
    }
  });

  return output.join('\n').trim() + '\n';
}

export function exportSlug(route) {
  const slug = String(route?.slug || '')
    .trim()
    .replace(/^\/+|\/+$/g, '')
    .replace(/[^a-zA-Z0-9\u4e00-\u9fa5]+/g, '-')
    .replace(/^-|-$/g, '');
  return slug || 'page';
}
