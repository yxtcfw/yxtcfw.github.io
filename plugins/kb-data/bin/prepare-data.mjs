// 手动数据准备入口：与 astro build 自动钩子走同一套逻辑。
// 自动构建无需调用本脚本；保留它只是为了方便本地/CI 手动重建数据层。
import { resolveProjectRoot, runDataBuild } from '../index.mjs';

const root = resolveProjectRoot();
await runDataBuild({ root });
console.log(`[prepare-data] 数据层就绪：${root}`);
