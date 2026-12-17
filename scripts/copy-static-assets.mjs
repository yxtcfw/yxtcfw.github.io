#!/usr/bin/env node
// 统一站点静态资源复制器：把 content/ 下所有非 md 文件按相对路径原样复制到 dist/。
// H5、CNAME、图片等都是真源文件；md 由 Astro 构建，site.config.json 不输出。
// 若目标文件已存在且字节不同，构建失败，避免静默覆盖 Astro 产物。
import fs from 'node:fs';
import path from 'node:path';
import { PROJECT_ROOT, CONTENT_ROOT } from '../src/project-root.mjs';

const DIST_ROOT = path.join(PROJECT_ROOT, 'dist');
const SKIP_NAMES = new Set(['site.config.json']);
const RESERVED_REL = new Set([
  'index.html',
  '404.html',
  'sitemap.xml',
  'robots.txt',
]);

function isReservedRel(rel) {
  const posix = rel.split(path.sep).join('/');
  return RESERVED_REL.has(posix) || posix.startsWith('_astro/');
}

function collect(sourceRoot, relativeRoot = '', out = []) {
  for (const name of fs.readdirSync(sourceRoot).sort()) {
    if (name.startsWith('.') || name.startsWith('_')) continue;
    if (SKIP_NAMES.has(name)) continue;
    if (!relativeRoot && name.toLowerCase() === 'readme.md') continue;
    const full = path.join(sourceRoot, name);
    const rel = relativeRoot ? `${relativeRoot}/${name}` : name;
    const stat = fs.lstatSync(full);
    if (stat.isSymbolicLink()) continue;

    if (stat.isDirectory()) {
      collect(full, rel, out);
      continue;
    }
    if (!stat.isFile() || name.toLowerCase().endsWith('.md')) continue;
    if (isReservedRel(rel)) {
      throw new Error(`静态资源占用生成产物路径，拒绝复制：${rel}`);
    }
    out.push({ full, rel });
  }
  return out;
}

function sameBytes(a, b) {
  const left = fs.readFileSync(a);
  const right = fs.readFileSync(b);
  return left.length === right.length && Buffer.compare(left, right) === 0;
}

function main() {
  if (!fs.existsSync(CONTENT_ROOT)) throw new Error(`内容根不存在：${CONTENT_ROOT}`);
  if (!fs.existsSync(DIST_ROOT)) {
    throw new Error(`站点产物目录不存在：${DIST_ROOT}（请先执行 Astro 构建）`);
  }
  const rootPrefix = path.resolve(DIST_ROOT).endsWith(path.sep)
    ? path.resolve(DIST_ROOT)
    : `${path.resolve(DIST_ROOT)}${path.sep}`;

  let copied = 0;
  let identical = 0;
  for (const item of collect(CONTENT_ROOT)) {
    const target = path.resolve(DIST_ROOT, item.rel);
    if (target !== path.resolve(DIST_ROOT) && !target.startsWith(rootPrefix)) {
      throw new Error(`静态资源目标越界：${item.rel}`);
    }
    if (fs.existsSync(target)) {
      if (!sameBytes(item.full, target)) {
        throw new Error(`静态资源冲突：${item.rel} 已存在于产物且内容不同`);
      }
      identical += 1;
      continue;
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(item.full, target);
    copied += 1;
  }

  const nojekyll = path.join(DIST_ROOT, '.nojekyll');
  if (!fs.existsSync(nojekyll)) fs.writeFileSync(nojekyll, '');

  console.log(`[static-assets] copied=${copied} identical=${identical}`);
}

main();
