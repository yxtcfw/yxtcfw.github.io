#!/usr/bin/env node
// 本地开发入口：启动单个 Astro dev 服务展示完整 content/ 树。
// /            -> content/index.md
// /hk/         -> content/hk/index.md
// 静态文件      -> content/ 下同名路径（按与 copy-static-assets 相同的排除规则）
// 不做 build-all / preview / 全量监听重建；热更新由 Astro/Vite 原生提供。
import { spawn } from 'node:child_process';
import path from 'node:path';
import { PROJECT_ROOT } from './discover-sites.mjs';

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 4321;
const node = process.platform === 'win32' ? 'node.exe' : 'node';

function parseArgs(argv) {
  const options = { host: DEFAULT_HOST, port: DEFAULT_PORT };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--host' && argv[i + 1]) {
      options.host = argv[i + 1];
      i += 1;
      continue;
    }
    if (arg === '--port' && argv[i + 1]) {
      options.port = Number(argv[i + 1]);
      i += 1;
      continue;
    }
    if (arg === '--help' || arg === '-h') {
      console.log([
        '用法：npm run dev -- [选项]',
        '  --host <host>  监听地址，默认 127.0.0.1',
        '  --port <port>  端口，默认 4321',
        '  Astro 原生热更新始终开启。',
      ].join('\n'));
      process.exit(0);
    }
    throw new Error(`未知参数：${arg}`);
  }
  if (!Number.isInteger(options.port) || options.port < 1 || options.port > 65535) {
    throw new Error(`端口非法：${options.port}`);
  }
  return options;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const astroCli = path.join(PROJECT_ROOT, 'node_modules', 'astro', 'bin', 'astro.mjs');
  const origin = `http://${options.host}:${options.port}`;

  console.log(`[dev] 统一站点入口：${origin}/`);
  console.log('[dev] content/ 下可发布静态文件按同名路径直出；Astro 原生热更新已开启，按 Ctrl+C 停止。');

  const child = spawn(node, [
    astroCli,
    'dev',
    '--host', options.host,
    '--port', String(options.port),
  ], {
    cwd: PROJECT_ROOT,
    stdio: 'inherit',
  });

  let stopping = false;
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    child.kill('SIGTERM');
    setTimeout(() => process.exit(0), 100).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  child.on('exit', (code, signal) => {
    process.exit(signal ? 1 : (code ?? 0));
  });
  child.on('error', (error) => {
    console.error(`[dev] Astro dev 启动失败：${error.message}`);
    process.exit(1);
  });
}

try {
  main();
} catch (error) {
  console.error(`[dev] ${error.message}`);
  process.exit(1);
}
