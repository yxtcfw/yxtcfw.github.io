import fs from 'node:fs';
import path from 'node:path';
import { entrySchema, faqSchema, knowledgeSchema } from './schemas.mjs';
import { DATA_DIR, SOURCE_DIR } from './project-root.mjs';

function readShards(dirname, schema) {
  const dir = path.join(SOURCE_DIR, dirname);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  const out = [];
  for (const file of files) {
    const doc = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    if (!Array.isArray(doc)) {
      throw new Error(`${dirname}/${file} 必须是数组分片`);
    }
    for (const item of doc) {
      const parsed = schema.safeParse(item);
      if (!parsed.success) {
        throw new Error(`${dirname}/${file} 校验失败：${parsed.error.issues[0]?.message ?? '未知错误'}`);
      }
      out.push(parsed.data);
    }
  }
  return out;
}

export function getEntries() {
  return readShards('entries', entrySchema);
}

// 文章由 content/ 目录 Markdown 在构建期直出；data/ 只留条目、FAQ、知识点。

// 条目详情原文已全源停存：结构化字段在 attributes，阅图只读条目 JSON，不读正文文件。

// FAQ 是独立数据集，不进 entries 分片，也不进搜索 records.json。
export function getFaqs() {
  const file = path.join(SOURCE_DIR, 'faqs.json');
  if (!fs.existsSync(file)) {
    throw new Error('缺少 plugins/kb-data/data-source/faqs.json，请先运行 FAQ 采集器（--network --apply）');
  }
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  const parsed = faqSchema.safeParse(doc);
  if (!parsed.success) {
    throw new Error(`faqs.json 校验失败：${parsed.error.issues[0]?.message ?? '未知错误'}`);
  }
  return parsed.data;
}

// knowledge 是人工/skill 从条目与原文提炼的知识池；分片由 MD 转换派生。
// 只读元数据接口，本批不建页面；missing 草稿态在此层过滤，不对外暴露。
export function getKnowledge() {
  const dir = path.join(DATA_DIR, 'knowledge');
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
    const doc = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    if (!Array.isArray(doc)) {
      throw new Error(`knowledge/${file} 必须是数组分片`);
    }
    for (const item of doc) {
      const parsed = knowledgeSchema.safeParse(item);
      if (!parsed.success) {
        throw new Error(`knowledge/${file} 校验失败：${parsed.error.issues[0]?.message ?? '未知错误'}`);
      }
      if (parsed.data.evidence !== 'missing') out.push(parsed.data);
    }
  }
  return out;
}

export function getRecords() {
  const file = path.join(DATA_DIR, 'index', 'records.json');
  if (!fs.existsSync(file)) return [];
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  return Array.isArray(doc?.records) ? doc.records : [];
}
