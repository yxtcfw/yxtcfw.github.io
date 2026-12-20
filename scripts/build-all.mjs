#!/usr/bin/env node
// 统一构建入口：只执行一次 Astro 构建，产物只有一个 dist/。
// 构建后复制 content/ 下的非 md 静态资源；按文件夹切分产物由 distribute-site.mjs 负责。
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { PROJECT_ROOT } from './discover-sites.mjs';

const node = process.platform === 'win32' ? 'node.exe' : 'node';

function runStep(label, script, args = []) {
  console.log(`[build] ${label}`);
  const result = spawnSync(node, [script, ...args], {
    cwd: PROJECT_ROOT,
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${label} 失败（exit=${result.status}）`);
}

function main() {
  const astroCli = path.join(PROJECT_ROOT, 'node_modules', 'astro', 'bin', 'astro.mjs');

  runStep('Astro 单次构建 content/ -> dist/', astroCli, ['build']);
  runStep('复制非 md 静态资源', path.join(PROJECT_ROOT, 'scripts', 'copy-static-assets.mjs'));

  console.log('[build] 完成：统一站点 dist/');
}

try {
  main();
} catch (error) {
  console.error(`[build] ${error.message}`);
  process.exit(1);
}
