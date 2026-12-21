// 助手气泡 / 视口对话 → 科幻 HUD PNG。
// 纯浏览器端实现：读取气泡可见文字与计算样式，Canvas 绘制并下载。
// 两种导出：
//   1) 单气泡（每条 AI 回复右上角相机）：renderAssistantBubbleImage → 1280×720 科幻 HUD 卡。
//   2) 视口对话（顶部 HUD 相机）：renderConversationImage → 1280×N 长图，只拼接当前窗口实际可见的对话内容。
// 视觉与前端气泡逐项对齐：半透明深蓝网格底、荧光青边框/四角装饰、扫描线、
// SYSTEM // PROMPT 顶栏 + 时间戳、✦ 头像 + 站点名、欢迎语、分组标签、荧光文字链接。
// 颜色全部从气泡 DOM 的计算样式读取，前端改样式时导出图自动跟随；不改对话内容、不联网。

const WIDTH = 1280;
const HEIGHT = 720;
const BODY_MAX_ROWS = 11;

const PAD = 56;          // 画布到气泡边框的留白
const INNER = 44;        // 气泡边框到内容的留白
const CORNER_FILL = 40;  // 四角装饰线长度

// 兜底色：仅在无法读取计算样式（如脱离页面调用）时使用，值与 site.css 一致。
const FALLBACK = {
  bg: 'rgba(6,17,31,0.76)',
  border: 'rgba(77,226,255,0.42)',
  ink: '#e8faff',
  link: '#7ce9ff',
  cyan: '#4de2ff',
  muted: 'rgba(127,155,176,0.92)',
  grid: 'rgba(77,226,255,0.055)',
  glow: 'rgba(77,226,255,0.14)',
};

const SANS = '"PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

// 从气泡元素读取真实计算样式，保证导出图与前端显示一致。
function readTheme(bubble) {
  const style = bubble ? window.getComputedStyle(bubble) : null;
  const pick = (selector, prop, fallback) => {
    const el = bubble?.querySelector(selector);
    const value = el ? window.getComputedStyle(el)[prop] : '';
    return value || fallback;
  };
  return {
    bg: style?.backgroundColor || FALLBACK.bg,
    border: style?.borderTopColor || FALLBACK.border,
    ink: pick('.kb-chat-welcome-text', 'color', FALLBACK.ink),
    link: pick('.kb-chat-welcome-link', 'color', FALLBACK.link),
    cyan: pick('.kb-chat-hud-topline', 'color', FALLBACK.cyan),
    label: pick('.kb-chat-welcome-label', 'color', FALLBACK.cyan),
    name: pick('.kb-chat-reply-label', 'color', FALLBACK.ink),
    avatar: pick('.kb-chat-reply-avatar', 'color', FALLBACK.cyan),
    time: pick('.kb-chat-hud-time', 'color', FALLBACK.muted),
    foot: FALLBACK.muted,
    grid: FALLBACK.grid,
    glow: FALLBACK.glow,
  };
}

function cleanText(node) {
  // 同时接受 DOM 节点与纯字符串：leadingTitle 拼好的是字符串，其余调用传的是节点。
  const raw = typeof node === 'string' ? node : String(node?.textContent || '');
  return raw.replace(/\s+/g, ' ').trim();
}

// 搜索结果链接内部是「标题 · 片段 · 来源」三段，标题本身可能被 <mark> 拆成多个节点。
// 只取第一个独立分隔符前的节点文本，既保留完整标题，又不会把长片段带进提示图。
function leadingTitle(link) {
  let text = '';
  for (const node of link.childNodes) {
    if (node.nodeType === 3 && node.textContent === ' · ') break;
    text += node.textContent || '';
  }
  return cleanText(text);
}

function stamp() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, '0');
  return `${now.getFullYear()}.${pad(now.getMonth() + 1)}.${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
}

function fileStamp() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

// 顶部 HUD 相机取「当前窗口真正看得见」的范围：固定顶栏下沿到输入栏上沿，
// 再与终端边框取交集。气泡/内容块只要与这段可视区相交就纳入导出，滚动后范围自动变化。
export function getVisibleViewportBounds() {
  const header = document.querySelector('header.kb-topbar');
  const dock = document.querySelector('.kb-chat-dock');
  const frame = document.querySelector('.kb-page-frame');
  const headerBottom = header ? header.getBoundingClientRect().bottom : 0;
  const dockTop = dock ? dock.getBoundingClientRect().top : window.innerHeight;
  const frameRect = frame ? frame.getBoundingClientRect() : null;
  const top = Math.max(0, headerBottom, frameRect ? frameRect.top : 0);
  const bottom = Math.min(window.innerHeight, dockTop, frameRect ? frameRect.bottom : window.innerHeight);
  return { top, bottom: Math.max(top + 1, bottom) };
}

function isVisibleElement(el, bounds) {
  if (!el || !bounds) return true;
  if (!el.getClientRects || !el.getClientRects().length) return false;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
  return rect.bottom > bounds.top && rect.top < bounds.bottom;
}

// 兜底取可见文字：按文本节点的真实行盒判断，避免把滚出视口的段落带进导出图。
function visibleText(el, bounds) {
  if (!el || !bounds) return cleanText(el);
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (parent.closest('script, style, [hidden], .kb-chat-hud-topline, .kb-chat-reply-head, .kb-chat-save-image, .kb-chat-copy-image, .kb-bubble-actions, .kb-chat-thinking, .kb-bubble-save, .kb-save-feedback')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const chunks = [];
  let node;
  while ((node = walker.nextNode())) {
    const range = document.createRange();
    range.selectNodeContents(node);
    const visible = Array.from(range.getClientRects())
      .some((rect) => rect.width > 0 && rect.height > 0 && rect.bottom > bounds.top && rect.top < bounds.bottom);
    if (visible) chunks.push(node.nodeValue);
  }
  return cleanText(chunks.join(' '));
}

// cloneNode 后元素顺序与源节点一致，建立映射即可在克隆体上摘除 UI 控件，同时用源节点量测可见性。
function mapCloneToOriginal(clone, original) {
  const map = new WeakMap();
  const cloneWalker = document.createTreeWalker(clone, NodeFilter.SHOW_ELEMENT);
  const originalWalker = document.createTreeWalker(original, NodeFilter.SHOW_ELEMENT);
  let cloneNode;
  while ((cloneNode = cloneWalker.nextNode())) {
    const originalNode = originalWalker.nextNode();
    if (!originalNode) break;
    map.set(cloneNode, originalNode);
  }
  return map;
}

// 通用内容提取：适配三类 AI 气泡——欢迎气泡、正文/列表气泡、搜索回复气泡。
// 返回 [{ kind:'lead'|'label'|'item', text, href }]，供单气泡图与视口对话图复用。
// visibleOnly=true 时只返回与 viewport 相交的内容块；单气泡存图不传该参数，行为不变。
export function collectAssistantContent(bubble, options = {}) {
  if (!bubble) return [];
  const visibleOnly = options.visibleOnly === true;
  const bounds = options.viewport || null;
  const clone = bubble.cloneNode(true);
  const sourceMap = visibleOnly ? mapCloneToOriginal(clone, bubble) : null;
  clone.querySelectorAll('.kb-chat-hud-topline, .kb-chat-reply-head, .kb-chat-save-image, .kb-chat-copy-image, .kb-bubble-actions, .kb-chat-thinking, .kb-bubble-save, .kb-save-feedback').forEach((el) => el.remove());
  const vis = (el) => !visibleOnly || isVisibleElement(sourceMap?.get(el) || el, bounds);

  const segments = [];
  const intro = clone.querySelector('.kb-chat-welcome-text');
  if (intro && vis(intro)) segments.push({ kind: 'lead', text: cleanText(intro) });

  clone.querySelectorAll('.kb-chat-welcome-group').forEach((group) => {
    if (!vis(group)) return;
    const label = cleanText(group.querySelector('.kb-chat-welcome-label')) || '信息';
    const lines = Array.from(group.querySelectorAll('a')).filter(vis).map(cleanText).filter(Boolean);
    if (lines.length) segments.push({ kind: 'group', label, lines });
  });

  // 搜索结果：只取标题，避免长片段堆叠遮住底部信息。
  const results = Array.from(clone.querySelectorAll('.kb-chat-reply-item'))
    .filter(vis)
    .map(leadingTitle)
    .filter(Boolean)
    .slice(0, 5);
  if (results.length) segments.push({ kind: 'group', label: '检索结果', lines: results });

  const notice = clone.querySelector('.kb-chat-reply-empty, .kb-chat-failure-text');
  if (notice && vis(notice)) segments.push({ kind: 'lead', text: cleanText(notice) });

  // 正文 / 列表气泡：按块级元素逐段提取，保留标题层级与链接，去掉「查看原文」这类纯操作文字。
  if (!segments.length) {
    const blocks = Array.from(clone.querySelectorAll('h1, h2, h3, h4, p, li, blockquote, pre, td, th, a, .kb-list-summary'))
      .filter((el) => {
        if (!vis(el)) return false;
        // 跳过已由更外层块包含的重复文本节点：只保留自身含文本且没有同级块级子元素的节点。
        if (el.closest('pre') && el.tagName !== 'PRE') return false;
        return Boolean(cleanText(el));
      });
    const seen = new Set();
    blocks.forEach((el) => {
      const text = cleanText(el);
      if (!text || seen.has(text)) return;
      if (/^(查看原文|存图|已保存|保存失败|生成中)/.test(text)) return;
      seen.add(text);
      const tag = el.tagName.toLowerCase();
      if (/^h[1-4]$/.test(tag)) segments.push({ kind: 'label', text });
      else if (tag === 'a') segments.push({ kind: 'item', text, href: el.getAttribute('href') || '' });
      else segments.push({ kind: 'lead', text });
    });
  }

  if (!segments.length) {
    const text = visibleOnly ? visibleText(bubble, bounds) : cleanText(clone);
    if (text) segments.push({ kind: 'lead', text });
  }
  return segments;
}

function wrapText(ctx, text, maxWidth, maxLines) {
  const chars = Array.from(String(text || ''));
  const lines = [];
  let index = 0;

  while (index < chars.length && lines.length < maxLines) {
    let line = '';
    while (index < chars.length) {
      const next = line + chars[index];
      if (line && ctx.measureText(next).width > maxWidth) break;
      line = next;
      index += 1;
    }
    if (line) lines.push(line);
  }

  if (index < chars.length && lines.length) {
    let last = lines[lines.length - 1];
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
      last = last.slice(0, -1);
    }
    lines[lines.length - 1] = `${last}…`;
  }
  return lines;
}

// 气泡路径：12px 圆角，左下角收到 4px（与 kb-chat-bubble-assistant 一致）。
function bubblePath(ctx, x, y, width, height) {
  const r = 12;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function corner(ctx, x, y, dx, dy, theme) {
  ctx.strokeStyle = theme.cyan;
  ctx.lineWidth = 3;
  ctx.globalAlpha = 0.68;
  ctx.beginPath();
  ctx.moveTo(x + dx * CORNER_FILL, y);
  ctx.lineTo(x, y);
  ctx.lineTo(x, y + dy * CORNER_FILL);
  ctx.stroke();
  ctx.globalAlpha = 1;
}

function drawBackdrop(ctx, theme) {
  // 画布外底：与页面一致的深蓝，让半透明气泡有承接。
  const base = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT);
  base.addColorStop(0, '#f5f7fb');
  base.addColorStop(1, '#e7ecf3');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  // 气泡本体：放大版助手气泡，半透明深蓝底 + 网格 + 径向光晕。
  const x = PAD;
  const y = PAD;
  const w = WIDTH - PAD * 2;
  const h = HEIGHT - PAD * 2;
  ctx.save();
  bubblePath(ctx, x, y, w, h);
  ctx.clip();
  ctx.fillStyle = '#06111f';
  ctx.fillRect(x, y, w, h);
  ctx.globalAlpha = 0.76;
  ctx.fillStyle = theme.bg;
  ctx.fillRect(x, y, w, h);
  ctx.globalAlpha = 1;

  const glow = ctx.createRadialGradient(x + w * 0.82, y, 0, x + w * 0.82, y, w * 0.62);
  glow.addColorStop(0, theme.glow);
  glow.addColorStop(1, 'rgba(77,226,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(x, y, w, h);

  ctx.strokeStyle = theme.grid;
  ctx.lineWidth = 1;
  for (let gx = x; gx <= x + w; gx += 32) {
    ctx.beginPath();
    ctx.moveTo(gx, y);
    ctx.lineTo(gx, y + h);
    ctx.stroke();
  }
  for (let gy = y; gy <= y + h; gy += 32) {
    ctx.beginPath();
    ctx.moveTo(x, gy);
    ctx.lineTo(x + w, gy);
    ctx.stroke();
  }
  ctx.restore();

  // 荧光边框 + 内发光。
  ctx.save();
  bubblePath(ctx, x, y, w, h);
  ctx.strokeStyle = theme.border;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.shadowColor = theme.cyan;
  ctx.shadowBlur = 22;
  ctx.strokeStyle = 'rgba(77,226,255,0.08)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();

  // 四角装饰（对应 ::before）。
  const inset = 18;
  corner(ctx, x + inset, y + inset, 1, 1, theme);
  corner(ctx, x + w - inset, y + inset, -1, 1, theme);
  corner(ctx, x + inset, y + h - inset, 1, -1, theme);
  corner(ctx, x + w - inset, y + h - inset, -1, -1, theme);

  // 扫描线（对应 ::after）。
  ctx.save();
  bubblePath(ctx, x, y, w, h);
  ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,0.028)';
  for (let sy = y; sy < y + h; sy += 4) ctx.fillRect(x, sy, w, 1);
  ctx.restore();
}

function drawTopline(ctx, theme) {
  const left = PAD + INNER;
  const right = WIDTH - PAD - INNER;
  const y = PAD + INNER + 4;

  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.font = `600 20px ${MONO}`;
  ctx.fillStyle = theme.cyan;
  ctx.fillText('SYSTEM // PROMPT', left, y);

  ctx.textAlign = 'right';
  ctx.font = `17px ${MONO}`;
  ctx.fillStyle = theme.time;
  ctx.fillText(stamp(), right, y + 2);
  ctx.textAlign = 'left';
}

function drawIdentity(ctx, theme, siteName) {
  const left = PAD + INNER;
  const top = PAD + INNER + 48;

  // ✦ 头像（对应 kb-chat-reply-avatar）。
  ctx.beginPath();
  ctx.arc(left + 17, top + 17, 17, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(77,226,255,0.1)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(77,226,255,0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = theme.avatar;
  ctx.font = `18px ${SANS}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('✦', left + 17, top + 18);
  ctx.textAlign = 'left';

  // 站点名（对应 kb-chat-reply-label，已与站点名一致）。
  ctx.textBaseline = 'top';
  ctx.font = `600 22px ${SANS}`;
  ctx.fillStyle = theme.name;
  ctx.fillText(siteName || '站点助手', left + 46, top + 7);

  // 分隔线（对应 reply-head 的下边框）。
  ctx.strokeStyle = 'rgba(77,226,255,0.18)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(left, top + 48);
  ctx.lineTo(WIDTH - PAD - INNER, top + 48);
  ctx.stroke();
}

function buildRows(ctx, segments, maxWidth) {
  const rows = [];
  segments.forEach((segment, segmentIndex) => {
    if (segment.kind === 'lead') {
      ctx.font = `500 26px ${SANS}`;
      wrapText(ctx, segment.text, maxWidth, 3).forEach((line, index) => {
        rows.push({ kind: index === 0 ? 'lead' : 'leadCont', text: line, height: 36 });
      });
    } else if (segment.kind === 'group') {
      rows.push({ kind: 'label', text: segment.label || '信息', height: 34 });
      ctx.font = `23px ${SANS}`;
      (segment.lines || []).forEach((line) => {
        wrapText(ctx, line, maxWidth - 24, 2).forEach((wrapped, index) => {
          rows.push({ kind: index === 0 ? 'item' : 'itemCont', text: wrapped, height: 32 });
        });
      });
    } else if (segment.kind === 'label') {
      rows.push({ kind: 'label', text: segment.text, height: 34 });
    } else if (segment.kind === 'item') {
      ctx.font = `23px ${SANS}`;
      wrapText(ctx, segment.text, maxWidth - 24, 2).forEach((wrapped, index) => {
        rows.push({ kind: index === 0 ? 'item' : 'itemCont', text: wrapped, height: 32 });
      });
    }
    if (segmentIndex < segments.length - 1) rows.push({ kind: 'gap', height: 10 });
  });
  return rows.slice(0, BODY_MAX_ROWS);
}

function drawRows(ctx, segments, theme) {
  const left = PAD + INNER;
  const right = WIDTH - PAD - INNER;
  const bodyTop = PAD + INNER + 112;
  const bottom = HEIGHT - PAD - 34;
  const maxWidth = right - left;
  const rows = buildRows(ctx, segments, maxWidth);
  let y = bodyTop;
  let truncated = false;

  ctx.save();
  ctx.beginPath();
  ctx.rect(left - 6, bodyTop - 8, maxWidth + 12, bottom - bodyTop + 12);
  ctx.clip();

  for (const row of rows) {
    if (y + row.height > bottom) { truncated = true; break; }
    if (row.kind === 'gap') { y += row.height; continue; }

    if (row.kind === 'label') {
      ctx.font = `600 19px ${SANS}`;
      ctx.fillStyle = theme.label;
      ctx.fillText(row.text, left, y);
      y += row.height;
      continue;
    }

    if (row.kind === 'lead' || row.kind === 'leadCont') {
      ctx.font = `500 26px ${SANS}`;
      ctx.fillStyle = row.kind === 'lead' ? theme.ink : theme.ink;
      ctx.fillText(row.text, left, y);
      y += row.height;
      continue;
    }

    // 前端气泡内链接是纯文字、无符号前缀，这里保持一致，仅做缩进区分层级。
    ctx.font = `23px ${SANS}`;
    ctx.fillStyle = theme.link;
    ctx.fillText(row.text, left + 20, y);
    y += row.height;
  }

  if (truncated) {
    ctx.font = `18px ${MONO}`;
    ctx.fillStyle = theme.time;
    ctx.fillText('… 更多内容请查看原消息', left, bottom - 6);
  }
  ctx.restore();
}

function drawFoot(ctx, theme) {
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = `17px ${SANS}`;
  ctx.fillStyle = theme.foot;
  // 右移避开左下角四角装饰线（装饰占 x≈PAD+18 ~ PAD+58）。
  ctx.fillText('结果来自站内目录 · 不生成新答案', PAD + INNER + 52, HEIGHT - PAD - 26);
}

export function renderAssistantBubbleImage(bubble, options = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('当前浏览器不支持 Canvas 2D');

  const theme = readTheme(bubble);
  const siteName = String(options.siteName || '').trim() || '站点助手';
  drawBackdrop(ctx, theme);
  drawTopline(ctx, theme);
  drawIdentity(ctx, theme, siteName);
  drawRows(ctx, collectAssistantContent(bubble), theme);
  drawFoot(ctx, theme);
  return canvas;
}

function saveCanvas(canvas, filename) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      const link = document.createElement('a');
      link.download = filename;
      // 临时下载锚点挂在 body 上，其 click 会冒泡到页面级「点击外部恢复开场」监听；
      // 必须就地截断，否则一次存图会把当前对话清空。
      link.addEventListener('click', (event) => event.stopPropagation());
      if (blob) {
        const url = URL.createObjectURL(blob);
        link.href = url;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else {
        link.href = canvas.toDataURL('image/png');
        document.body.appendChild(link);
        link.click();
        link.remove();
      }
      resolve({ filename, width: canvas.width, height: canvas.height });
    }, 'image/png');
  });
}

export async function downloadAssistantBubbleImage(bubble, options = {}) {
  const canvas = renderAssistantBubbleImage(bubble, options);
  const filename = `kb-system-prompt-${fileStamp()}.png`;
  return saveCanvas(canvas, filename);
}

// ---- 视口对话长图：把当前窗口可见的气泡按序拼成一张科幻 HUD 长图 ----

// 把内容片段论成绘制行（带 kind 决定颜色/层级）。
function segmentsToRows(ctx, segments, maxWidth) {
  const rows = [];
  segments.forEach((segment, segmentIndex) => {
    if (segment.kind === 'lead') {
      ctx.font = `500 25px ${SANS}`;
      wrapText(ctx, segment.text, maxWidth, 8).forEach((line, index) => {
        rows.push({ kind: index === 0 ? 'lead' : 'leadCont', text: line, height: 36 });
      });
    } else if (segment.kind === 'group') {
      rows.push({ kind: 'label', text: segment.label || '信息', height: 34 });
      ctx.font = `23px ${SANS}`;
      segment.lines.forEach((line) => {
        wrapText(ctx, line, maxWidth - 26, 4).forEach((wrapped, index) => {
          rows.push({ kind: index === 0 ? 'item' : 'itemCont', text: wrapped, height: 32 });
        });
      });
    } else if (segment.kind === 'label') {
      rows.push({ kind: 'label', text: segment.text, height: 34 });
    } else if (segment.kind === 'item') {
      ctx.font = `23px ${SANS}`;
      wrapText(ctx, segment.text, maxWidth - 26, 4).forEach((wrapped, index) => {
        rows.push({ kind: index === 0 ? 'item' : 'itemCont', text: wrapped, height: 32 });
      });
    }
    if (segmentIndex < segments.length - 1) rows.push({ kind: 'gap', height: 10 });
  });
  return rows;
}

// 收集对话：按 DOM 顺序遍历助手气泡与用户气泡。
// 顶部 HUD 相机传 visibleOnly=true，仅保留与视口相交的气泡及其中可见内容块。
export function collectConversation(bubbles, options = {}) {
  const siteName = String(options.siteName || '').trim() || '站点助手';
  const visibleOnly = options.visibleOnly === true;
  const bounds = options.viewport || null;
  return Array.from(bubbles || [])
    .filter((bubble) => !visibleOnly || isVisibleElement(bubble, bounds))
    .map((bubble) => {
      const isUser = bubble.classList.contains('kb-chat-bubble-user');
      const role = isUser ? 'user' : 'assistant';
      const segments = isUser
        ? [{ kind: 'lead', text: visibleOnly ? visibleText(bubble, bounds) : cleanText(bubble) }]
        : collectAssistantContent(bubble, { visibleOnly, viewport: bounds });
      return { role, segments: segments.filter((s) => s.text || s.lines) };
    })
    .filter((entry) => entry.segments.length);
}

// 绘制单张对话卡（长图中的一条消息），返回占用高度。
function drawConversationCard(ctx, entry, rect, theme, siteName) {
  const { x, y, w } = rect;
  const isUser = entry.role === 'user';
  const headerH = 44;
  const padX = 46;
  const padTop = 20;
  const padBottom = 24;
  const contentTop = y + headerH + padTop;
  const maxWidth = w - padX * 2;

  ctx.save();
  bubblePath(ctx, x, y, w, rect.h);
  ctx.fillStyle = 'rgba(6,17,31,0.92)';
  ctx.fill();
  ctx.strokeStyle = theme.border;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  // 四角装饰：用户与助手使用同一套 HUD 卡视觉，仅靠左右对齐区分角色。
  const inset = 14;
  const fillLen = 26;
  ctx.save();
  ctx.strokeStyle = theme.cyan;
  ctx.lineWidth = 3;
  ctx.globalAlpha = 0.7;
  [[x + inset, y + inset, 1, 1], [x + w - inset, y + inset, -1, 1],
   [x + inset, y + rect.h - inset, 1, -1], [x + w - inset, y + rect.h - inset, -1, -1]]
    .forEach(([cx, cy, dx, dy]) => {
      ctx.beginPath();
      ctx.moveTo(cx + dx * fillLen, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + dy * fillLen);
      ctx.stroke();
    });
  ctx.restore();

  // 角色头：用户 / 站点名 + 时间戳
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.font = `600 20px ${MONO}`;
  ctx.fillStyle = theme.cyan;
  ctx.fillText(isUser ? 'USER // 提问' : `SYSTEM // ${siteName}`, x + padX, y + 18);
  ctx.textAlign = 'right';
  ctx.font = `16px ${MONO}`;
  ctx.fillStyle = theme.time;
  ctx.fillText(stamp(), x + w - padX, y + 20);
  ctx.textAlign = 'left';

  // 分隔线
  ctx.strokeStyle = 'rgba(77,226,255,0.16)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + padX, y + headerH - 6);
  ctx.lineTo(x + w - padX, y + headerH - 6);
  ctx.stroke();

  // 内容行
  let lineY = contentTop;
  const rows = segmentsToRows(ctx, entry.segments, maxWidth);
  for (const row of rows) {
    if (row.kind === 'gap') { lineY += row.height; continue; }
    if (row.kind === 'label') {
      ctx.font = `600 19px ${SANS}`;
      ctx.fillStyle = theme.label;
      ctx.fillText(row.text, x + padX, lineY);
    } else if (row.kind === 'lead' || row.kind === 'leadCont') {
      ctx.font = `500 25px ${SANS}`;
      ctx.fillStyle = theme.ink;
      ctx.fillText(row.text, x + padX, lineY);
    } else {
      ctx.font = `23px ${SANS}`;
      ctx.fillStyle = theme.link;
      ctx.fillText(row.text, x + padX + 22, lineY);
    }
    lineY += row.height;
  }
  return rect.h;
}

// 视口对话长图：宽 1280，高度按当前可见内容自适应。
export function renderConversationImage(entries, options = {}) {
  const WIDTH_C = 1280;
  const PAD = 40;
  const GAP = 20;
  const TOP = 92;
  const BOTTOM = 64;
  const cardW = WIDTH_C - PAD * 2;
  const probe = document.createElement('canvas').getContext('2d');
  const theme = readTheme(options.anchor || null);
  const siteName = String(options.siteName || '').trim() || '站点助手';

  // 先量算每张卡高度。
  const measured = (entries || []).map((entry) => {
    const maxWidth = cardW - 46 * 2;
    const rows = segmentsToRows(probe, entry.segments, maxWidth);
    const rowsH = rows.reduce((sum, row) => sum + row.height, 0);
    return { entry, h: Math.max(132, 44 + 20 + rowsH + 24) };
  });
  const totalH = measured.reduce((sum, item) => sum + item.h, 0)
    + GAP * Math.max(0, measured.length - 1) + TOP + BOTTOM;

  const canvas = document.createElement('canvas');
  canvas.width = WIDTH_C;
  canvas.height = Math.max(480, Math.ceil(totalH));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('当前浏览器不支持 Canvas 2D');

  // 深空底 + 细网格
  const base = ctx.createLinearGradient(0, 0, 0, canvas.height);
  base.addColorStop(0, '#071422');
  base.addColorStop(1, '#040c17');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, WIDTH_C, canvas.height);
  ctx.strokeStyle = 'rgba(77,226,255,0.035)';
  ctx.lineWidth = 1;
  for (let gx = 0; gx <= WIDTH_C; gx += 32) {
    ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, canvas.height); ctx.stroke();
  }
  for (let gy = 0; gy <= canvas.height; gy += 32) {
    ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(WIDTH_C, gy); ctx.stroke();
  }

  // 顶部总标题
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.font = `600 26px ${MONO}`;
  ctx.fillStyle = theme.cyan;
  ctx.fillText('SYSTEM // CONVERSATION', PAD, 30);
  ctx.textAlign = 'right';
  ctx.font = `18px ${MONO}`;
  ctx.fillStyle = theme.time;
  ctx.fillText(`${siteName}  ·  ${stamp()}`, WIDTH_C - PAD, 34);
  ctx.textAlign = 'left';

  let y = TOP;
  measured.forEach(({ entry, h }) => {
    drawConversationCard(ctx, entry, { x: PAD, y, w: cardW, h }, theme, siteName);
    y += h + GAP;
  });
  return canvas;
}

export async function downloadConversationImage(bubbles, options = {}) {
  const visibleOnly = options.visibleOnly === true;
  const viewport = visibleOnly ? (options.viewport || getVisibleViewportBounds()) : null;
  const scoped = { ...options, visibleOnly, viewport };
  const entries = collectConversation(bubbles, scoped);
  const canvas = renderConversationImage(entries, scoped);
  const prefix = visibleOnly ? 'kb-conversation-visible' : 'kb-conversation';
  const filename = `${prefix}-${fileStamp()}.png`;
  return saveCanvas(canvas, filename);
}
