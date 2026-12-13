import { z } from 'zod';

export const entrySchema = z.object({
  id: z.string().regex(/^ent-[0-9]{8}-[0-9a-f]{6}$/),
  title: z.string().min(1),
  tags: z.array(z.string()).default([]),
  summary: z.string().min(1),
  source: z.string().optional(),
  url: z.string().optional(),
  cover: z.string().optional(),
  published_at: z.string().min(1),
  hot: z.number().int().nonnegative().default(0),
  attributes: z.record(z.string(), z.unknown()).optional(),
  _sample: z.boolean().optional(),
}).passthrough();

export const knowledgeSchema = z.object({
  id: z.string().regex(/^kn-[0-9]{8}-[0-9a-f]{6}$/),
  title: z.string().min(1),
  summary: z.string().min(10),
  tags: z.array(z.string()).default([]),
  topics: z.array(z.string()).default([]),
  evidence: z.enum(['observed', 'inferred', 'missing']),
  source_refs: z.array(z.string()).default([]),
  derivation: z.string().nullable().optional(),
  slug: z.string().regex(/^[a-z0-9-]+$/).optional(),
  published_at: z.string().min(1),
  words: z.number().int().nonnegative().default(0),
  content_path: z.string().min(1),
  updated_at: z.string().optional(),
  body_hash: z.string().optional(),
  _sample: z.boolean().optional(),
}).passthrough();

export const faqItemSchema = z.object({
  id: z.string().min(1),
  question: z.string().min(1),
  answer: z.string().min(1),
  source: z.string().optional(),
  sourceUrl: z.string().optional(),
  group: z.string().optional(),
  sourceId: z.string().optional(),
}).passthrough();

export const faqSchema = z.object({
  schema: z.literal('faqs/v1'),
  segments: z.array(z.object({
    id: z.string().min(1),
    label: z.string().min(1),
    source: z.string().optional(),
    sourceUrl: z.string().optional(),
    groups: z.array(z.object({
      id: z.string().min(1),
      label: z.string().min(1),
      items: z.array(faqItemSchema).default([]),
    })).default([]),
  })),
  summary: z.object({
    officialCount: z.number().int().nonnegative(),
    manualCount: z.number().int().nonnegative(),
    total: z.number().int().nonnegative(),
  }),
}).passthrough();

export const recordSchema = z.object({
  id: z.string().min(1),
  type: z.literal('entry'),
  title: z.string(),
  tags: z.array(z.string()),
  summary: z.string(),
  hot: z.number(),
  words: z.number(),
  content_path: z.string().nullable().optional(),
  tokenizer: z.string().optional(),
  tokens: z.array(z.string()),
  phrase: z.string(),
}).passthrough();
