// kb-landing Astro integration（H5 only）：根目录 h5/ 下的落地页与统一菜单配置在构建期输出到 dist/h5/。
// h5/<id>.html 是人工直接维护的自包含静态 HTML；h5/menu.json 是全站落地页共用的菜单配置。
// 本插件只负责统一复制输出与 dev 路由，不渲染模板、不写回真源、不恢复 promo/landing.html。
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROJECT_ROOT } from '../../src/project-root.mjs';

export const H5_SOURCE_DIR = path.join(PROJECT_ROOT, 'h5');
export const H5_OUTPUT_PREFIX = 'h5';
export const H5_MENU_SOURCE_NAME = 'menu.json';
export const H5_MENU_REL_PATH = 'h5/menu.json';

// 只接受 h5/<id>.html 形态，拒绝越界、隐藏段与绝对路径。
function safeIdFromRel(rel) {
  const normalized = String(rel ?? '').replace(/\\/g, '/');
  const match = normalized.match(/^h5\/([a-z0-9-]+)\.html$/);
  return match ? match[1] : null;
}

// 收集根目录 h5/ 下所有 <id>.html，返回 { id, relPath }。
export function collectH5Sources({ sourceDir = H5_SOURCE_DIR } = {}) {
  const out = [];
  let entries;
  try {
    entries = fsSync.readdirSync(sourceDir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name.startsWith('_')) continue;
    if (!entry.isFile() || !entry.name.endsWith('.html')) continue;
    const id = safeIdFromRel(`h5/${entry.name}`);
    if (id) out.push({ id, relPath: `h5/${id}.html` });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

// 构建期把 h5/<id>.html 逐字节复制到 dist/h5/<id>.html。
export async function buildH5Outputs({ outDir, sourceDir = H5_SOURCE_DIR } = {}) {
  const root = path.resolve(outDir);
  const outputs = [];
  for (const source of collectH5Sources({ sourceDir })) {
    const target = path.join(root, source.relPath);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.copyFile(path.join(sourceDir, `${source.id}.html`), target);
    outputs.push(source.relPath);
  }

  const menuSource = path.join(sourceDir, H5_MENU_SOURCE_NAME);
  const menuTarget = path.join(root, H5_MENU_REL_PATH);
  try {
    await fs.access(menuSource);
  } catch {
    throw new Error(`缺少落地页菜单配置：${menuSource}`);
  }
  await fs.mkdir(path.dirname(menuTarget), { recursive: true });
  await fs.copyFile(menuSource, menuTarget);
  outputs.push(H5_MENU_REL_PATH);
  return outputs;
}

// dev 期按 /h5/<id>.html 与 /h5/menu.json 提供 h5/ 下源；命中才响应，否则交给后续路由。
export function createH5DevMiddleware({ sourceDir = H5_SOURCE_DIR } = {}) {
  return function kbH5DevMiddleware(req, res, next) {
    const rawUrl = typeof req?.url === 'string' ? req.url : '/';
    let pathname = rawUrl.split(/[?#]/, 1)[0] || '/';
    try {
      pathname = decodeURIComponent(pathname);
    } catch {
      next();
      return;
    }

    const htmlMatch = pathname.match(/^\/h5\/([a-z0-9-]+)\.html$/);
    const isMenu = pathname === `/${H5_MENU_REL_PATH}`;
    if (!htmlMatch && !isMenu) {
      next();
      return;
    }

    const sourcePath = isMenu
      ? path.join(sourceDir, H5_MENU_SOURCE_NAME)
      : path.join(sourceDir, `${htmlMatch[1]}.html`);
    let body;
    try {
      body = fsSync.readFileSync(sourcePath);
    } catch {
      next();
      return;
    }

    res.statusCode = 200;
    res.setHeader('Content-Type', isMenu
      ? 'application/json; charset=utf-8'
      : 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(body);
  };
}

export function kbLandingIntegration() {
  return {
    name: 'kb-landing-h5',
    hooks: {
      'astro:config:setup': ({ command, updateConfig } = {}) => {
        if (command !== 'dev' || typeof updateConfig !== 'function') return;
        updateConfig({
          vite: {
            plugins: [
              {
                name: 'kb-landing-h5-dev-routes',
                enforce: 'pre',
                configureServer(server) {
                  server?.middlewares?.use(createH5DevMiddleware());
                },
              },
            ],
          },
        });
      },
      'astro:build:done': async ({ dir, logger } = {}) => {
        const outDir = dir instanceof URL
          ? fileURLToPath(dir)
          : path.resolve(String(dir ?? path.join(PROJECT_ROOT, 'dist')));
        const outputs = await buildH5Outputs({ outDir });
        const pageCount = outputs.filter((rel) => rel.endsWith('.html')).length;
        const hasMenu = outputs.includes(H5_MENU_REL_PATH);
        if (logger && typeof logger.info === 'function') {
          logger.info(`[kb-landing] 已统一构建 dist/h5/ 下 ${pageCount} 个落地页与 ${hasMenu ? 1 : 0} 个菜单配置`);
        }
      },
    },
  };
}
