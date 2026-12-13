// kb-data Astro integration：build/dev 时调用插件内 Python 数据层。
// 源根固定为插件目录（脚本 / data 真源）；输出根为站点根（--root / KB_PROJECT_ROOT）。
// 零网络；只调用本地脚本，不把密钥或路径之外的状态写进产物。
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const PLUGIN_ROOT = path.resolve(fileURLToPath(new URL('.', import.meta.url)));
export const PLUGIN_PYTHON = path.join(PLUGIN_ROOT, 'python');
export const PLUGIN_DATA_SOURCE = path.join(PLUGIN_ROOT, 'data-source');

export function resolveProjectRoot(cwd = process.cwd(), env = process.env) {
  return env.KB_PROJECT_ROOT ? path.resolve(env.KB_PROJECT_ROOT) : path.resolve(cwd);
}

export function resolveSourceRoot(env = process.env) {
  return env.KB_DATA_SOURCE_ROOT
    ? path.resolve(env.KB_DATA_SOURCE_ROOT)
    : PLUGIN_DATA_SOURCE;
}

export function resolvePython(env = process.env) {
  return env.KB_PYTHON || env.PYTHON || 'python3';
}

export function runPythonDataBuild({
  root,
  sourceRoot,
  python = resolvePython(),
  spawnSyncFn = spawnSync,
} = {}) {
  const projectRoot = path.resolve(root ?? resolveProjectRoot());
  const script = path.join(PLUGIN_PYTHON, 'build.py');
  const args = [script, '--root', projectRoot];
  if (sourceRoot) args.push('--source-root', path.resolve(sourceRoot));
  const result = spawnSyncFn(python, args, {
    cwd: projectRoot,
    encoding: 'utf8',
    stdio: 'inherit',
  });
  if (result?.error) throw result.error;
  if (result?.status !== 0) {
    throw new Error(`Python 数据构建失败（${python}, exit=${result?.status ?? 'unknown'}）`);
  }
  return result;
}

export async function runDataBuild({
  root,
  sourceRoot,
  python,
  env = process.env,
  spawnSyncFn = spawnSync,
} = {}) {
  const projectRoot = path.resolve(root ?? resolveProjectRoot(process.cwd(), env));
  const result = runPythonDataBuild({
    root: projectRoot,
    sourceRoot: sourceRoot ?? (env.KB_DATA_SOURCE_ROOT ? resolveSourceRoot(env) : undefined),
    python: python ?? resolvePython(env),
    spawnSyncFn,
  });
  return result;
}

export function dataWatchPaths(root) {
  void root;
  return [
    path.join(PLUGIN_DATA_SOURCE, 'entries'),
    path.join(PLUGIN_DATA_SOURCE, 'knowledge-source'),
    path.join(PLUGIN_DATA_SOURCE, 'faqs.json'),
    path.join(PLUGIN_DATA_SOURCE, 'schema', '*.json'),
    path.join(PLUGIN_PYTHON, '*.py'),
    path.join(PLUGIN_PYTHON, 'collectors', '**', '*.py'),
  ];
}

function isInside(file, dir) {
  const rel = path.relative(dir, path.resolve(file));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

export function sourceFileChanged(file, root) {
  if (!file) return false;
  const absolute = path.resolve(file);
  if (isInside(absolute, PLUGIN_DATA_SOURCE)) {
    const rel = path.relative(PLUGIN_DATA_SOURCE, absolute);
    if (rel === 'faqs.json') return true;
    if (rel.startsWith(`entries${path.sep}`) && rel.endsWith('.json')) return true;
    if (rel.startsWith(`knowledge-source${path.sep}`) && rel.endsWith('.jsonl')) return true;
    return rel.startsWith(`schema${path.sep}`) && rel.endsWith('.json');
  }
  if (isInside(absolute, PLUGIN_PYTHON)) return absolute.endsWith('.py');
  void root;
  return false;
}

function info(logger, message) {
  if (logger && typeof logger.info === 'function') logger.info(message);
  else console.log(message);
}

export function kbDataIntegration({
  root,
  sourceRoot,
  python,
  debounceMs = 80,
  spawnSyncFn = spawnSync,
} = {}) {
  let projectRoot = path.resolve(root ?? resolveProjectRoot());
  let timer = null;

  async function rebuild(logger) {
    info(logger, '[kb-data] 开始构建（插件真源 → 站点派生数据）');
    await runDataBuild({
      root: projectRoot,
      sourceRoot,
      python,
      spawnSyncFn,
    });
  }

  function scheduleRebuild(logger) {
    if (timer) clearTimeout(timer);
    timer = setTimeout(async () => {
      timer = null;
      try {
        await rebuild(logger);
      } catch (error) {
        if (logger && typeof logger.error === 'function') logger.error(String(error));
        else console.error(error);
      }
    }, debounceMs);
  }

  return {
    name: 'kb-data-plugin',
    hooks: {
      'astro:config:done': ({ config }) => {
        if (config?.root) {
          projectRoot = config.root instanceof URL
            ? fileURLToPath(config.root)
            : path.resolve(String(config.root));
        }
      },
      'astro:build:start': async ({ logger } = {}) => { await rebuild(logger); },
      'astro:server:setup': async ({ server, logger }) => {
        await rebuild(logger);
        server.watcher.add(dataWatchPaths(projectRoot));
        const onChange = (file) => {
          if (sourceFileChanged(file, projectRoot)) scheduleRebuild(logger);
        };
        server.watcher.on('change', onChange);
        server.watcher.on('add', onChange);
        server.watcher.on('unlink', onChange);
      },
    },
  };
}

export default kbDataIntegration;
