// 站点发现器：扫描所有带 site.config.json 的站点，生成发布矩阵。
// 包括根站 content/site.config.json 与每个 content/<id>/site.config.json；
// 项目仍只构建一次统一站点，所有静态产物统一发布到各自仓库的 gh-pages 分支；
// 根站发布 dist/，子站原地分发后发布 dist/<id>/。
// 目标仓库与分支来自各站点配置，脚本与 workflow 零硬编码仓库名。
// 用法：node scripts/discover-sites.mjs [--github-output <path>]
//   stdout 始终输出 JSON 数组；带 --github-output 时额外写入 matrix=<json>。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(HERE, '..');
const CONTENT_ROOT = path.join(PROJECT_ROOT, 'content');
const ROOT_CONFIG = path.join(CONTENT_ROOT, 'site.config.json');
const SAFE_ID = /^[a-z0-9][a-z0-9-]*$/;
const SAFE_REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const SAFE_BRANCH = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;

function readConfig(file, dirName, { isRoot = false } = {}) {
  const label = isRoot ? '根站' : `站点 ${dirName}`;
  if (!isRoot && !SAFE_ID.test(dirName)) {
    throw new Error(`站点文件夹名非法：${dirName}（只允许小写字母、数字、连字符）`);
  }
  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`读取站点配置失败 ${file}：${error.message}`);
  }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    throw new Error(`站点配置必须是对象：${file}`);
  }

  const configId = String(doc.id ?? '').trim();
  const id = isRoot ? configId : (configId || dirName);
  if (!SAFE_ID.test(id)) {
    throw new Error(`${label} 的 id 非法：${id || '(空)'}`);
  }
  if (isRoot && id !== 'root') {
    throw new Error(`根站 id 必须为 root：${file} 中为 ${id}`);
  }
  if (!isRoot && configId && configId !== dirName) {
    throw new Error(`站点 id 与文件夹名不一致：${file} 中为 ${configId}，文件夹为 ${dirName}`);
  }

  const repo = String(doc.repo ?? '').trim();
  if (!SAFE_REPO.test(repo)) {
    throw new Error(`${label} 的 repo 非法或缺失：${repo || '(空)'}（应为 owner/repo）`);
  }
  const branch = String(doc.branch ?? 'gh-pages').trim() || 'gh-pages';
  if (!SAFE_BRANCH.test(branch) || branch.includes('..') || branch.endsWith('/') || branch.endsWith('.')) {
    throw new Error(`${label} 的 branch 非法：${doc.branch}`);
  }
  const cname = String(doc.cname ?? '').trim();

  let previewPort;
  if (doc.previewPort !== undefined) {
    const parsed = Number(doc.previewPort);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
      throw new Error(`${label} 的 previewPort 非法：${doc.previewPort}`);
    }
    previewPort = parsed;
  }

  return {
    id,
    name: String(doc.name ?? id),
    description: String(doc.description ?? ''),
    url: String(doc.url ?? ''),
    repo,
    branch,
    cname,
    dir: isRoot ? 'content' : path.relative(PROJECT_ROOT, path.dirname(file)).split(path.sep).join('/'),
    configFile: path.relative(PROJECT_ROOT, file).split(path.sep).join('/'),
    outDir: isRoot ? 'dist' : `dist/${id}`,
    distribute: !isRoot,
    publishMode: 'branch',
    ...(previewPort ? { previewPort } : {}),
  };
}

export function discoverSites() {
  const sites = [];
  if (!fs.existsSync(CONTENT_ROOT)) {
    throw new Error(`内容根不存在：${CONTENT_ROOT}`);
  }
  if (!fs.existsSync(ROOT_CONFIG)) {
    throw new Error(`根站配置缺失：${ROOT_CONFIG}`);
  }
  sites.push(readConfig(ROOT_CONFIG, null, { isRoot: true }));
  for (const name of fs.readdirSync(CONTENT_ROOT).sort()) {
    if (name.startsWith('.') || name.startsWith('_')) continue;
    const dir = path.join(CONTENT_ROOT, name);
    if (!fs.statSync(dir).isDirectory()) continue;
    const config = path.join(dir, 'site.config.json');
    if (!fs.existsSync(config)) continue;
    sites.push(readConfig(config, name));
  }

  const ids = new Set();
  const targets = new Set();
  for (const site of sites) {
    if (ids.has(site.id)) throw new Error(`站点 id 重复：${site.id}`);
    ids.add(site.id);
    const key = `${site.repo}@${site.branch}`;
    if (targets.has(key)) {
      throw new Error(`站点仓库与分支重复：${key}（一个 gh-pages 分支只能对应一个站点）`);
    }
    targets.add(key);
  }
  return sites;
}

function parseArgs(argv) {
  let githubOutput = '';
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--github-output' && argv[i + 1]) {
      githubOutput = path.resolve(argv[i + 1]);
      i += 1;
    }
  }
  return { githubOutput };
}

function main() {
  const { githubOutput } = parseArgs(process.argv.slice(2));
  const sites = discoverSites();
  const json = JSON.stringify(sites);
  process.stdout.write(`${JSON.stringify(sites, null, 2)}\n`);
  if (githubOutput) {
    fs.appendFileSync(githubOutput, `matrix=${json}\n`, 'utf8');
  }
}

const invokedDirectly = process.argv[1]
  ? import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
  : false;
if (invokedDirectly) main();
