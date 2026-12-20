// 助手气泡 → 科幻 HUD 系统提示 PNG。
// 纯浏览器端实现：读取气泡可见文字与计算样式，Canvas 绘制一张「放大的助手气泡」并下载。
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

export function collectAssistantContent(bubble) {
  if (!bubble) return [];
  const clone = bubble.cloneNode(true);
  clone.querySelectorAll('.kb-chat-hud-topline, .kb-chat-reply-head, .kb-chat-save-image, .kb-chat-thinking').forEach((el) => el.remove());

  const segments = [];
  const intro = clone.querySelector('.kb-chat-welcome-text');
  if (intro) segments.push({ kind: 'lead', text: cleanText(intro) });

  clone.querySelectorAll('.kb-chat-welcome-group').forEach((group) => {
    const label = cleanText(group.querySelector('.kb-chat-welcome-label')) || '信息';
    const lines = Array.from(group.querySelectorAll('a')).map(cleanText).filter(Boolean);
    if (lines.length) segments.push({ kind: 'group', label, lines });
  });

  // 片段和来源留在页面气泡里，导出的提示图只保留完整页面标题，
  // 避免长行堆叠遮住底部信息。
  const results = Array.from(clone.querySelectorAll('.kb-chat-reply-item'))
    .map(leadingTitle)
    .filter(Boolean)
    .slice(0, 5);
  if (results.length) segments.push({ kind: 'group', label: '检索结果', lines: results });

  const notice = clone.querySelector('.kb-chat-reply-empty, .kb-chat-failure-text');
  if (notice) segments.push({ kind: 'lead', text: cleanText(notice) });

  if (!segments.length) {
    const text = cleanText(clone);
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
  const rl = 4;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + rl, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - rl);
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
    } else {
      rows.push({ kind: 'label', text: segment.label || '信息', height: 34 });
      ctx.font = `23px ${SANS}`;
      segment.lines.forEach((line) => {
        wrapText(ctx, line, maxWidth - 24, 2).forEach((wrapped, index) => {
          rows.push({ kind: index === 0 ? 'item' : 'itemCont', text: wrapped, height: 32 });
        });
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

export async function downloadAssistantBubbleImage(bubble, options = {}) {
  const canvas = renderAssistantBubbleImage(bubble, options);
  const filename = `kb-system-prompt-${fileStamp()}.png`;
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));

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
  return { filename, width: canvas.width, height: canvas.height };
}
