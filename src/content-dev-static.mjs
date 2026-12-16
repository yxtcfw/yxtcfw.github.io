// dev-only 静态映射：把 content/ 下所有可发布静态文件按同名 URL 路径直接提供。
// Astro dev 原生只服务 public/ 与 src/pages/，content/ 下的静态文件不会自动提供；
// 本集成只在 astro:server:setup（dev server 启动）时挂载，build 阶段完全不参与。
//
// 选择规则与 scripts/copy-static-assets.mjs 保持一致：
// - 跳过 .md / site.config.json / 隐藏或下划线开头的文件与目录 / 符号链接；
// - 跳过构建产物保留路径 index.html、sitemap.xml、robots.txt、_astro/；
// - 其他非目录普通文件全部按字节直出，未知扩展名用 application/octet-stream。
// 只读、零缓存；不修改 content/ 与 dist/。
import fs from 'node:fs';
import path from 'node:path';
import { CONTENT_ROOT } from './project-root.mjs';

const SKIP_NAMES = new Set(['site.config.json']);
const RESERVED_REL = new Set(['index.html', 'sitemap.xml', 'robots.txt']);

const MIME = Object.freeze({
  '.avif': 'image/avif',
  '.b64': 'text/plain; charset=utf-8',
  '.cjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.gif': 'image/gif',
  '.htm': 'text/html; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.mp4': 'video/mp4',
  '.otf': 'font/otf',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.xml': 'application/xml; charset=utf-8',
  '.yaml': 'text/yaml; charset=utf-8',
  '.yml': 'text/yaml; charset=utf-8',
  '.zip': 'application/zip',
});

const CONTENT_PREFIX = `${path.resolve(CONTENT_ROOT)}${path.sep}`;

function send(res, status, body, contentType) {
  res.statusCode = status;
  res.setHeader('Cache-Control', 'no-store');
  if (contentType) res.setHeader('Content-Type', contentType);
  res.end(body);
}

function isWithinContent(target) {
  const resolved = path.resolve(target);
  return resolved === path.resolve(CONTENT_ROOT) || resolved.startsWith(CONTENT_PREFIX);
}

function isReservedRel(rel) {
  const posix = rel.split(path.sep).join('/');
  return RESERVED_REL.has(posix) || posix.startsWith('_astro/');
}

function isSkippedName(name, isFile) {
  if (name.startsWith('.') || name.startsWith('_')) return true;
  if (SKIP_NAMES.has(name)) return true;
  return isFile && name.toLowerCase().endsWith('.md');
}

function mimeFor(target, basename) {
  if (basename === 'CNAME') return 'text/plain; charset=utf-8';
  return MIME[path.extname(target).toLowerCase()] || 'application/octet-stream';
}

// 按 URL 段逐个解码，避免 %2F / %5C 绕过路径段级校验。
function resolveRequestPath(pathname) {
  if (!pathname.startsWith('/') || pathname === '/' || pathname.endsWith('/')) return null;

  const segments = [];
  for (const raw of pathname.slice(1).split('/')) {
    if (!raw) return null;
    let segment;
    try {
      segment = decodeURIComponent(raw);
    } catch {
      return { badRequest: true };
    }
    if (!segment || segment === '.' || segment === '..') return { notFound: true };
    if (segment.includes('/') || segment.includes('\\') || segment.includes('\0')) {
      return { notFound: true };
    }
    segments.push(segment);
  }

  const last = segments[segments.length - 1];
  if (isSkippedName(last, true)) return null;
  if (segments.slice(0, -1).some((segment) => isSkippedName(segment, false))) return null;

  const target = path.resolve(CONTENT_ROOT, ...segments);
  if (!isWithinContent(target)) return { notFound: true };
  if (isReservedRel(path.relative(CONTENT_ROOT, target))) return null;
  return { target, basename: last };
}

export function contentDevStatic() {
  return {
    name: 'content-dev-static',
    hooks: {
      'astro:server:setup': ({ server }) => {
        server.middlewares.use((req, res, next) => {
          const method = String(req.method ?? 'GET').toUpperCase();
          if (method !== 'GET' && method !== 'HEAD') return next();

          const pathname = String(req.url ?? '').split(/[?#]/, 1)[0];
          const resolved = resolveRequestPath(pathname);
          if (!resolved) return next();
          if (resolved.badRequest) return send(res, 400, 'Bad request', 'text/plain; charset=utf-8');
          if (resolved.notFound) return send(res, 404, 'Not found', 'text/plain; charset=utf-8');

          let stat;
          try {
            stat = fs.lstatSync(resolved.target);
          } catch {
            return next();
          }
          if (stat.isSymbolicLink() || !stat.isFile()) return next();

          let body;
          try {
            body = fs.readFileSync(resolved.target);
          } catch {
            return next();
          }
          send(res, 200, method === 'HEAD' ? undefined : body, mimeFor(resolved.target, resolved.basename));
        });
      },
    },
  };
}

export default contentDevStatic;
