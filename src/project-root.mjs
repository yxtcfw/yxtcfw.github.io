// 统一项目根解析：构建期模块在 src/ 与 dist/chunks/ 中都必须定位到同一站点根。
// 优先级：KB_PROJECT_ROOT > cwd 向上查找 > 当前模块目录向上查找 > cwd 兜底。
// 只读路径解析；零网络、零写盘。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MODULE_URL = import.meta.url;

function ancestorDirs(startDir) {
  const out = [];
  let current = path.resolve(startDir);
  while (true) {
    out.push(current);
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return out;
}

function dirFromModuleUrl(moduleUrl) {
  const raw = String(moduleUrl ?? '');
  if (!raw) return process.cwd();
  if (raw.startsWith('file:')) return path.dirname(fileURLToPath(raw));
  return path.dirname(path.resolve(raw));
}

export function isProjectRootDir(dir) {
  const root = path.resolve(dir);
  return fs.existsSync(path.join(root, 'content', 'index.md')) ||
    fs.existsSync(path.join(root, 'plugins', 'kb-data', 'index.mjs')) ||
    (fs.existsSync(path.join(root, 'content')) && fs.existsSync(path.join(root, 'plugins', 'kb-data')));
}

export function resolveProjectRoot(options = {}) {
  const env = options.env ?? process.env;
  const cwd = options.cwd ?? process.cwd();
  const moduleUrl = options.moduleUrl ?? MODULE_URL;

  // 显式覆盖保持最高优先级，且不做标记校验：测试夹具可以只带所需子目录。
  if (env?.KB_PROJECT_ROOT) return path.resolve(env.KB_PROJECT_ROOT);

  const candidates = [
    ...ancestorDirs(cwd),
    ...ancestorDirs(dirFromModuleUrl(moduleUrl)),
  ];
  for (const candidate of candidates) {
    if (isProjectRootDir(candidate)) return candidate;
  }
  return path.resolve(cwd);
}

export const PROJECT_ROOT = resolveProjectRoot();
export const CONTENT_DIR = path.join(PROJECT_ROOT, 'content');
export const DATA_DIR = path.join(PROJECT_ROOT, 'data');
export const SOURCE_DIR = path.join(PROJECT_ROOT, 'plugins', 'kb-data', 'data-source');
