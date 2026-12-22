// 页面 / 气泡存图：直接把浏览器当前真实页面渲染成 PNG。
// 使用 html2canvas 读取实际 DOM 与计算样式，不使用独立 canvas 样式卡，不重绘气泡、边框、字体或颜色。
//   - 顶部 HUD 相机：保存当前窗口可见页面（含 HUD 顶栏、终端外框、对话内容与底部输入栏）。
//   - 每条 AI 气泡相机：先把该气泡滚动到可视区，再保存同一套页面外框与该气泡内容。
// 复制气泡内容改用 collectAssistantMarkdown()，与页面可见结构和正常 Markdown 契约同源。
// collectAssistantContent() 仅保留给导出取文等纯文本口径复用。

import html2canvas from 'html2canvas-pro';

function cleanText(node) {
  const raw = typeof node === 'string' ? node : String(node?.textContent || '');
  return raw.replace(/\s+/g, ' ').trim();
}

// 搜索结果链接内部是「标题 · 片段 · 来源」三段，标题本身可能被 <mark> 拆成多个节点。
function leadingTitle(link) {
  let text = '';
  for (const node of link.childNodes) {
    if (node.nodeType === 3 && node.textContent === ' · ') break;
    text += node.textContent || '';
  }
  return cleanText(text);
}

// 气泡复制口径：保留标题层级、摘要、链接显示文字与正文；去掉操作条和纯操作文案。
export function collectAssistantContent(bubble) {
  if (!bubble) return [];
  const clone = bubble.cloneNode(true);
  clone.querySelectorAll('.kb-chat-hud-topline, .kb-chat-reply-head, .kb-chat-save-image, .kb-chat-copy-image, .kb-bubble-actions, .kb-chat-thinking, .kb-bubble-save, .kb-save-feedback').forEach((el) => el.remove());

  const segments = [];
  clone.querySelectorAll('.kb-chat-welcome-group').forEach((group) => {
    const label = cleanText(group.querySelector('.kb-chat-welcome-label')) || '信息';
    const texts = Array.from(group.querySelectorAll(':scope > .kb-chat-welcome-text'))
      .map(cleanText).filter(Boolean);
    const lines = Array.from(group.querySelectorAll('a')).map(cleanText).filter(Boolean);
    if (texts.length) {
      segments.push({ kind: 'label', text: label });
      texts.forEach((text) => segments.push({ kind: 'lead', text }));
    }
    if (lines.length) segments.push({ kind: 'group', label, lines });
  });

  const results = Array.from(clone.querySelectorAll('.kb-chat-reply-item'))
    .map(leadingTitle)
    .filter(Boolean)
    .slice(0, 5);
  if (results.length) segments.push({ kind: 'group', label: '检索结果', lines: results });

  const notice = clone.querySelector('.kb-chat-reply-empty, .kb-chat-failure-text');
  if (notice) segments.push({ kind: 'lead', text: cleanText(notice) });

  if (!segments.length) {
    const blocks = Array.from(clone.querySelectorAll('h1, h2, h3, h4, p, li, blockquote, pre, td, th, a, .kb-list-summary'))
      .filter((el) => {
        if (el.closest('pre') && el.tagName !== 'PRE') return false;
        return Boolean(cleanText(el));
      });
    const seen = new Set();
    blocks.forEach((el) => {
      const text = cleanText(el);
      if (!text || seen.has(text)) return;
      if (/^(查看全文|查看原文|存图|已保存|保存失败|生成中|复制中|已复制|复制失败)/.test(text)) return;
      seen.add(text);
      const tag = el.tagName.toLowerCase();
      if (/^h[1-4]$/.test(tag)) segments.push({ kind: 'label', text });
      else if (tag === 'a') segments.push({ kind: 'item', text, href: el.getAttribute('href') || '' });
      else segments.push({ kind: 'lead', text });
    });
  }

  if (!segments.length) {
    const text = cleanText(clone);
    if (text) segments.push({ kind: 'lead', text });
  }
  return segments;
}

// 气泡复制口径：把当前气泡 DOM 转成正常 Markdown，而不是只取可见纯文本。
// 覆盖标题、段落、列表、表格、代码块、引用、水平线、链接、加粗、行内代码与图片；
// 页面导览 / 参考来源这类带标签的区块按「**标签** + 列表」输出，方便直接粘到任意 AI 继续对话。
const NODE_TEXT = 3;
const NODE_ELEMENT = 1;
const COPY_REMOVE_SELECTOR = [
  '.kb-chat-hud-topline',
  '.kb-chat-reply-head',
  '.kb-chat-save-image',
  '.kb-chat-copy-image',
  '.kb-bubble-actions',
  '.kb-bubble-actions-outside',
  '.kb-chat-thinking',
  '.kb-bubble-save',
  '.kb-save-feedback',
  'img.kb-title-bg-image',
  'img[alt=""]',
].join(',');

function escapeInlineText(text) {
  return String(text || '').replace(/([\\`*_[\]])/g, '\\$1');
}

function safeMarkdownHref(raw) {
  const href = String(raw || '').trim();
  if (!href) return '';
  if (/^https?:\/\//i.test(href)) return href;
  if (/^\/(?!\/)/.test(href)) return href;
  if (/^#/.test(href)) return href;
  return '';
}

function inlineMarkdown(node) {
  if (node.nodeType === NODE_TEXT) return escapeInlineText(node.nodeValue || '');
  if (node.nodeType !== NODE_ELEMENT) return '';
  const tag = node.tagName.toLowerCase();
  const children = () => Array.from(node.childNodes).map(inlineMarkdown).join('');

  if (tag === 'a') {
    // 卡片气泡的根节点可能包着整块块级内容，链接文字需要压成单行再输出。
    const label = (children() || cleanText(node)).replace(/\s+/g, ' ').trim();
    const href = safeMarkdownHref(node.getAttribute('href') || '');
    return href ? `[${label}](${href})` : label;
  }
  if (tag === 'strong' || tag === 'b') {
    const text = children();
    return text ? `**${text}**` : '';
  }
  if (tag === 'em' || tag === 'i') {
    const text = children();
    return text ? `*${text}*` : '';
  }
  if (tag === 'code') {
    const text = children() || cleanText(node);
    return text ? `\`${text}\`` : '';
  }
  if (tag === 'br') return '\n';
  if (tag === 'img') {
    const alt = cleanText(node.getAttribute('alt') || '');
    const src = safeMarkdownHref(node.getAttribute('src') || '');
    return alt && src ? `![${alt}](${src})` : alt;
  }
  return children();
}

function tableMarkdown(table) {
  const rows = Array.from(table.querySelectorAll('tr')).map((tr) =>
    Array.from(tr.children).map((cell) =>
      inlineMarkdown(cell).replace(/\n+/g, ' ').replace(/\|/g, '\\|').trim()
    )
  );
  if (!rows.length) return '';
  const head = rows[0];
  const lines = [
    `| ${head.join(' | ')} |`,
    `| ${head.map(() => '---').join(' | ')} |`,
  ];
  rows.slice(1).forEach((row) => lines.push(`| ${row.join(' | ')} |`));
  return lines.join('\n');
}

function listMarkdown(list, ordered, depth = 0) {
  const lines = [];
  Array.from(list.children).forEach((item, index) => {
    if (item.tagName.toLowerCase() !== 'li') return;
    const nested = [];
    const own = [];
    Array.from(item.childNodes).forEach((child) => {
      if (child.nodeType === NODE_ELEMENT && /^(ul|ol)$/i.test(child.tagName)) nested.push(child);
      else own.push(child);
    });
    const ownNode = item.cloneNode(false);
    own.forEach((child) => ownNode.appendChild(child.cloneNode(true)));
    const text = childBlocks(ownNode).replace(/\n+/g, ' ').trim();
    const marker = ordered ? `${index + 1}.` : '-';
    lines.push(`${'  '.repeat(depth)}${marker} ${text}`.trimEnd());
    nested.forEach((child) => lines.push(listMarkdown(child, child.tagName.toLowerCase() === 'ol', depth + 1)));
  });
  return lines.join('\n');
}

function labelledBlockMarkdown(node) {
  const labelNode = node.querySelector('.kb-chat-welcome-label');
  const label = labelNode ? cleanText(labelNode) : '';
  const parts = [];
  if (label) parts.push(`**${label}**`);
  Array.from(node.querySelectorAll(':scope > .kb-chat-welcome-text, :scope > .kb-chat-answer-text'))
    .map(cleanText)
    .filter(Boolean)
    .forEach((text) => parts.push(text));
  Array.from(node.querySelectorAll(':scope > a')).forEach((link) => {
    const text = cleanText(link) || '';
    const href = safeMarkdownHref(link.getAttribute('href') || '');
    parts.push(href ? `- [${text}](${href})` : `- ${text}`);
  });
  return parts.join('\n\n');
}

function blockMarkdown(node) {
  if (node.nodeType === NODE_TEXT) {
    const text = escapeInlineText(node.nodeValue || '').trim();
    return text;
  }
  if (node.nodeType !== NODE_ELEMENT) return '';

  const tag = node.tagName.toLowerCase();
  if (node.classList?.contains('kb-chat-welcome-group') || node.classList?.contains('kb-chat-answer-sources')) {
    return labelledBlockMarkdown(node);
  }
  if (tag === 'pre') {
    const code = node.querySelector('code') || node;
    const language = (String(code.className || '').match(/language-([\w-]+)/) || [])[1] || '';
    const text = String(code.textContent || '').replace(/\n+$/, '');
    return `\`\`\`${language}\n${text}\n\`\`\``;
  }
  if (/^h[1-6]$/.test(tag)) {
    const text = inlineMarkdown(node).trim();
    return text ? `${'#'.repeat(Number(tag.slice(1)))} ${text}` : '';
  }
  if (tag === 'p') return inlineMarkdown(node).trim();
  if (tag === 'hr') return '---';
  if (tag === 'blockquote') {
    const inner = childBlocks(node);
    return inner
      ? inner.split('\n').map((line) => (line ? `> ${line}` : '>')).join('\n')
      : '';
  }
  if (tag === 'ul' || tag === 'ol') return listMarkdown(node, tag === 'ol');
  if (tag === 'table') return tableMarkdown(node);
  if (tag === 'a') return inlineMarkdown(node).trim();
  if (tag === 'div' || tag === 'section' || tag === 'article' || tag === 'main' || tag === 'li') {
    return childBlocks(node);
  }
  return inlineMarkdown(node).trim();
}

function childBlocks(parent) {
  const parts = [];
  Array.from(parent.childNodes).forEach((child) => {
    const markdown = blockMarkdown(child);
    if (markdown) parts.push(markdown);
  });
  return parts.join('\n\n');
}

export function collectAssistantMarkdown(bubble) {
  if (!bubble) return '';
  const clone = bubble.cloneNode(true);
  clone.querySelectorAll(COPY_REMOVE_SELECTOR).forEach((el) => el.remove());
  // 根节点本身也可能是可点击卡片 <a>，不能直接跳过它去遍历子节点。
  return blockMarkdown(clone).replace(/\n{3,}/g, '\n\n').trim();
}

function fileStamp() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

// html2canvas 对 <input> 的文字基线处理在移动端会偏移，克隆体里换成同尺寸文本块，
// 保证导出图里的输入内容与浏览器可见效果一致。
const TEXT_INPUT_TYPES = new Set(['text', 'search', 'url', 'email', 'tel', 'password', 'number']);

function snapshotTextInputs() {
  return [...document.querySelectorAll('input')].map((input) => {
    const type = String(input.getAttribute('type') || 'text').toLowerCase();
    const computed = window.getComputedStyle(input);
    const placeholder = window.getComputedStyle(input, '::placeholder');
    const rect = input.getBoundingClientRect();
    return {
      type,
      value: input.value || '',
      placeholder: input.getAttribute('placeholder') || '',
      replace: TEXT_INPUT_TYPES.has(type) && rect.width > 0 && rect.height > 0,
      placeholderColor: placeholder && placeholder.color ? placeholder.color : computed.color,
      style: {
        flex: computed.flex,
        alignSelf: computed.alignSelf,
        boxSizing: computed.boxSizing,
        width: computed.width,
        minWidth: computed.minWidth,
        height: computed.height,
        padding: computed.padding,
        margin: computed.margin,
        border: computed.border,
        borderRadius: computed.borderRadius,
        backgroundColor: computed.backgroundColor,
        color: computed.color,
        fontFamily: computed.fontFamily,
        fontSize: computed.fontSize,
        fontWeight: computed.fontWeight,
        fontStyle: computed.fontStyle,
        letterSpacing: computed.letterSpacing,
        textAlign: computed.textAlign,
        lineHeight: `${Math.max(1, Math.round(rect.height))}px`,
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'clip',
      },
    };
  });
}

function restoreTextInputs(clonedDoc, snapshots) {
  clonedDoc.querySelectorAll('input').forEach((input, index) => {
    const snapshot = snapshots[index];
    if (!snapshot || !snapshot.replace) return;
    const text = snapshot.value
      ? (snapshot.type === 'password' ? '•'.repeat(snapshot.value.length) : snapshot.value)
      : snapshot.placeholder;
    const textBlock = clonedDoc.createElement('div');
    textBlock.textContent = text;
    Object.assign(textBlock.style, snapshot.style);
    if (!snapshot.value) textBlock.style.color = snapshot.placeholderColor;
    input.parentNode?.replaceChild(textBlock, input);
  });
}

// 气泡单卡存图不保留整屏高度：算出「顶栏 + 目标气泡 + 底栏」所需高度，
// 克隆体里把目标气泡移到顶栏下方，并把固定顶栏/底栏/外框 reposition 到这张紧凑画布上。
function bubbleCaptureLayout(focusBubbleId) {
  if (!focusBubbleId) return null;
  const bubble = document.querySelector(`[data-chat-bubble-id="${focusBubbleId}"]`);
  if (!bubble) return null;
  const rect = bubble.getBoundingClientRect();
  const header = document.querySelector('header.kb-topbar');
  const dock = document.querySelector('.kb-chat-dock');
  const frame = document.querySelector('.kb-page-frame');
  const headerRect = header?.getBoundingClientRect();
  const dockRect = dock?.getBoundingClientRect();
  const frameRect = frame?.getBoundingClientRect();
  const inset = Number.parseFloat(window.getComputedStyle(document.body).getPropertyValue('--kb-frame-inset')) || 8;
  const headerTop = headerRect ? headerRect.top : inset;
  const headerHeight = headerRect ? headerRect.height : 0;
  const dockHeight = dockRect ? dockRect.height : 0;
  const bubbleTop = Math.ceil(headerTop + headerHeight + 18);
  return {
    bubbleRectTop: rect.top,
    bubbleTop,
    height: Math.ceil(bubbleTop + Math.max(1, rect.height) + dockHeight + 18),
    dockHeight,
    headerTop,
    frameTop: frameRect ? frameRect.top : inset,
  };
}

// 直接渲染当前浏览器可见页面：页面存图尺寸就是视口；气泡存图按目标气泡高度压缩外框。
// focusBubbleId 非空时，克隆体里只保留目标气泡所在对话行，其余对话行与操作条隐藏，
// 页面边框（HUD 顶栏 / 终端外框 / 底部输入栏）照常保留，得到「页面边框 + 单个气泡」的图。
export async function renderVisiblePageCanvas({ focusBubbleId = '' } = {}) {
  if (document.fonts && document.fonts.ready) await document.fonts.ready;
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const width = Math.max(1, Math.floor(window.innerWidth));
  const inputSnapshots = snapshotTextInputs();
  const bubbleLayout = bubbleCaptureLayout(focusBubbleId);
  const height = bubbleLayout ? bubbleLayout.height : Math.max(1, Math.floor(window.innerHeight));
  const scrollX = window.scrollX || window.pageXOffset || 0;
  const scrollY = window.scrollY || window.pageYOffset || 0;
  const bodyBg = window.getComputedStyle(document.body).backgroundColor;
  // 清晰度：跟随设备像素比，低 DPI 屏至少 2×，超高 DPI 封顶 3×，
  // 避免 Retina 屏上 1× PNG 放大后文字发虚；宽高仍按 CSS 视口，html2canvas 内部按 scale 放大物理像素。
  const dpr = Number(window.devicePixelRatio) || 1;
  const scale = Math.min(Math.max(dpr, 2), 3);
  return html2canvas(document.body, {
    backgroundColor: bodyBg && bodyBg !== 'rgba(0, 0, 0, 0)' ? bodyBg : '#06111f',
    scale,
    logging: false,
    useCORS: false,
    allowTaint: false,
    imageTimeout: 1000,
    removeContainer: true,
    width,
    height,
    x: scrollX,
    y: scrollY,
    ignoreElements: (element) => element.tagName === 'SCRIPT',
    // 远程图片只允许在真实页面显示；截图克隆体里移除，避免跨域等待或污染画布。
    onclone: (clonedDoc) => {
      // 输入文字必须在克隆体里改成普通文本块，避免移动端 <input> 基线偏移。
      restoreTextInputs(clonedDoc, inputSnapshots);
      clonedDoc.querySelectorAll('img[src], video[src], iframe[src], source[src]').forEach((el) => {
        const src = el.getAttribute('src') || '';
        if (/^https?:\/\//i.test(src)) el.removeAttribute('src');
      });
      clonedDoc.querySelectorAll('[style]').forEach((el) => {
        const inline = el.getAttribute('style') || '';
        if (!/https?:\/\//i.test(inline)) return;
        el.setAttribute('style', inline.replace(/url\(\s*["']?https?:\/\/[^)"']+["']?\s*\)/g, 'none'));
      });
      // html2canvas 无法正确还原 fixed 装饰层的网格背景、内阴影与 backdrop-filter：
      // 克隆体里会把它们叠成一层半透明遮罩（右侧竖条 / 顶栏灰块）。
      // 截图里只保留边框与纯色 chrome，视觉与真实页面一致但不产生遮罩。
      const captureStyle = clonedDoc.createElement('style');
      captureStyle.textContent = [
        '.kb-page-frame{background-image:none!important;box-shadow:none!important}',
        '.kb-page-frame::before,.kb-page-frame::after{display:none!important}',
        '.kb-topbar,.kb-chat-dock{background-image:none!important;box-shadow:none!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important}',
      ].join('');
      clonedDoc.head.appendChild(captureStyle);
      // 单气泡存图：用 visibility 保留原布局与滚动位置，只隐藏非目标对话行和操作条。
      // 不能用 display:none——文档高度塌陷会让 fixed 边框坐标错乱、截图全空。
      if (focusBubbleId) {
        clonedDoc.querySelectorAll('.kb-chat-row').forEach((row) => {
          if (!row.querySelector(`[data-chat-bubble-id="${focusBubbleId}"]`)) {
            row.style.setProperty('visibility', 'hidden', 'important');
          }
        });
        clonedDoc.querySelectorAll('.kb-bubble-actions-outside').forEach((bar) => {
          bar.style.setProperty('visibility', 'hidden', 'important');
        });
        // 紧凑外框：目标气泡移到顶栏下方，固定栏按压缩后的高度重新定位。
        if (bubbleLayout) {
          const target = clonedDoc.querySelector(`[data-chat-bubble-id="${focusBubbleId}"]`);
          const row = target?.closest('.kb-chat-row');
          if (row) {
            row.style.setProperty('transform', `translateY(${bubbleLayout.bubbleTop - bubbleLayout.bubbleRectTop}px)`, 'important');
          }
          const header = clonedDoc.querySelector('header.kb-topbar');
          if (header) {
            header.style.setProperty('top', `${bubbleLayout.headerTop}px`, 'important');
            header.style.setProperty('bottom', 'auto', 'important');
          }
          const dock = clonedDoc.querySelector('.kb-chat-dock');
          if (dock) {
            dock.style.setProperty('top', `${bubbleLayout.height - bubbleLayout.dockHeight}px`, 'important');
            dock.style.setProperty('bottom', 'auto', 'important');
          }
          const frame = clonedDoc.querySelector('.kb-page-frame');
          if (frame) {
            frame.style.setProperty('top', `${bubbleLayout.frameTop}px`, 'important');
            frame.style.setProperty('bottom', 'auto', 'important');
            frame.style.setProperty('height', `${bubbleLayout.height - bubbleLayout.frameTop}px`, 'important');
          }
        }
      }
    },
  });
}

// 把目标气泡滚到可视区中心；过长气泡按顶部对齐，保证能看到对应内容。
async function revealBubble(bubble) {
  const savedY = window.scrollY || window.pageYOffset || 0;
  if (!bubble) return savedY;
  const header = document.querySelector('header.kb-topbar');
  const dock = document.querySelector('.kb-chat-dock');
  const topLimit = header ? header.getBoundingClientRect().bottom + 12 : 12;
  const bottomLimit = dock ? dock.getBoundingClientRect().top - 12 : window.innerHeight - 12;
  const available = Math.max(120, bottomLimit - topLimit);
  const rect = bubble.getBoundingClientRect();
  const offset = rect.height <= available
    ? topLimit + (available - rect.height) / 2
    : topLimit;
  const targetY = Math.max(0, Math.min(savedY + rect.top - offset,
    document.documentElement.scrollHeight - window.innerHeight));
  window.scrollTo(0, targetY);
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return savedY;
}

function saveCanvas(canvas, filename) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('PNG 生成失败'));
        return;
      }
      const link = document.createElement('a');
      link.download = filename;
      // 下载锚点冒泡会触发页面「点击外部恢复总结」监听，必须就地截断。
      link.addEventListener('click', (event) => event.stopPropagation());
      const url = URL.createObjectURL(blob);
      link.href = url;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
      resolve({ filename, width: canvas.width, height: canvas.height });
    }, 'image/png');
  });
}

export async function downloadPageImage() {
  const canvas = await renderVisiblePageCanvas();
  return saveCanvas(canvas, `kb-page-visible-${fileStamp()}.png`);
}

export async function downloadAssistantBubbleImage(bubble) {
  const savedY = await revealBubble(bubble);
  const focusBubbleId = bubble?.dataset.chatBubbleId || '';
  try {
    const canvas = await renderVisiblePageCanvas({ focusBubbleId });
    return saveCanvas(canvas, `kb-bubble-view-${fileStamp()}.png`);
  } finally {
    window.scrollTo(0, savedY);
  }
}
