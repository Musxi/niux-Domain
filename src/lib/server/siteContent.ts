import { z } from 'zod';
import { GUIDES_DATA, PLATFORM_FAQS, type GuideArticle } from '../guides';

const slug = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,99}$/);
const line = z.string().trim().min(1).max(400);
const paragraph = z.string().trim().min(1).max(12000);
const link = z.string().max(2048).url().startsWith('https://');
const image = z.union([link, z.string().regex(/^\/images\/[\w/-]+\.(?:webp|png|jpg|svg|avif)$/i)]);
const faq = z.object({ q: line, a: paragraph }).strict();
const guide = z.object({
  slug, title: line, summary: paragraph, targetAudience: line,
  categoryKey: z.enum(['geo','dns','billing']), category: line,
  updatedAt: z.string().date(), readMinutes: z.number().int().positive().max(240),
  steps: z.array(z.object({ title: line, body: paragraph, code: paragraph.optional() }).strict()).min(1),
  faqs: z.array(faq),
  dnsTemplate: z.array(z.object({ type: line, host: line, value: line, proxied: line, ttl: line }).strict()).optional(),
}).strict();
const copy = z.object({
  desc: line, headline: line, lead: paragraph, view: paragraph, needs: paragraph,
  action: line, tags: z.array(line).max(16),
}).partial().strict();
const project = z.object({
  slug, zh: copy.optional(), en: copy.optional(),
  env: z.array(line).min(1).max(10).optional(), art: image.optional(),
  gallery: z.array(image).max(20).optional(), docsUrl: link.optional(),
  tryUrl: link.optional(), modelUrl: link.optional(),
}).strict();
const edition = z.object({
  guides: z.array(guide).max(100).default([]),
  faqs: z.array(faq).min(1).max(100).optional(),
  heroTitle: line.optional(), heroSubtitle: paragraph.optional(),
}).strict();
const unique = (values: string[]) => new Set(values).size === values.length;
export const contentSchema = z.object({
  revision: z.number().int().positive().safe(),
  projects: z.array(project).max(500).default([]),
  picks: z.array(slug).max(4).refine(unique).optional(),
  zh: edition.default({}), en: edition.default({}),
}).strict().refine(c => unique(c.projects.map(p => p.slug)) &&
  unique(c.zh.guides.map(g => g.slug)) && unique(c.en.guides.map(g => g.slug)) &&
  c.zh.guides.map(g => g.slug).sort().join() === c.en.guides.map(g => g.slug).sort().join(),
  'Duplicate project or unpaired guide');
type Content = z.infer<typeof contentSchema>;
const empty = contentSchema.parse({ revision: 1 });
let preview: Content | undefined;

export async function readContent(env: CloudflareEnv): Promise<Content | undefined> {
  if (!env.DB) return env.ALLOW_DEV_MOCK_AUTH === 'true' ? preview : undefined;
  const row = await env.DB.prepare("SELECT value FROM system_settings WHERE key = 'site_content'").first<{value:string}>();
  return row ? contentSchema.parse(JSON.parse(row.value)) : undefined;
}

export async function publishContent(env: CloudflareEnv, next: Content) {
  const value = JSON.stringify(next);
  if (env.DB) {
    const result = await env.DB.prepare(`INSERT INTO system_settings(key,value) VALUES ('site_content',?)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP
      WHERE json_extract(excluded.value,'$.revision') > json_extract(system_settings.value,'$.revision')`)
      .bind(value).run();
    if (!result.success) throw new Error('Content write failed');
  } else if (env.ALLOW_DEV_MOCK_AUTH === 'true') {
    if (!preview || preview.revision < next.revision) preview = next;
  } else throw new Error('D1 required');
  const saved = await readContent(env);
  return saved?.revision === next.revision && JSON.stringify(saved) === value;
}

export async function publicContent(env: CloudflareEnv) {
  try {
    return await readContent(env);
  } catch (error) {
    console.error('[site-content] using bundled content', error);
    return undefined;
  }
}

const perRequest = new WeakMap<object, Promise<ReturnType<typeof resolveDocs>>>();
function resolveDocs(content = empty) {
  function articles(lang: 'zh' | 'en'): GuideArticle[] {
    const entries = new Map(GUIDES_DATA[lang].map(g => [g.slug, g]));
    for (const g of content[lang].guides) entries.set(g.slug, g);
    return [...entries.values()].map(g => g.faqs === PLATFORM_FAQS[lang] && content[lang].faqs
      ? { ...g, faqs: content[lang].faqs! } : g);
  }
  return {
    GUIDES_DATA: { zh: articles('zh'), en: articles('en') },
    PLATFORM_FAQS: { zh: content.zh.faqs ?? PLATFORM_FAQS.zh, en: content.en.faqs ?? PLATFORM_FAQS.en },
  };
}
export function siteDocs(locals: { env: CloudflareEnv }) {
  const docs = perRequest.get(locals) ?? publicContent(locals.env).then(resolveDocs);
  perRequest.set(locals, docs);
  return docs;
}
