import { z } from 'zod';
import type { NewsCandidate, OssNewsView } from './ossStore';
import type { OssNewsLocale } from '../ossSeed';
import { CANDIDATES, textLocale } from './ossNewsPolicy';

const translation = z.object({
  seq: z.number().int().positive().safe(),
  id: z.string().regex(/^[\w.:-]{1,128}$/),
  target: z.enum(['en','zh']),
  title: z.string().trim().min(2).max(360),
  brief: z.string().trim().max(1200),
}).strict();
export const submission = z.object({
  site: z.string().min(1).max(128),
  items: z.array(translation).max(CANDIDATES),
}).strict();
type Translation = z.infer<typeof translation>;
type Cache = Map<number,Translation>;
const key = (site: string) => 'oss_news_translations_v1:' + site;

// A damaged optional cache cannot hide native news. Rebuild invalid entries on the next sync.
async function cacheSnapshot(db: D1Database, site: string) {
  const row = await db.prepare('SELECT value FROM system_settings WHERE key = ?').bind(key(site)).first<{value:string}>();
  const cache: Cache = new Map();
  if (row) {
    try {
      const list = JSON.parse(row.value);
      if (!Array.isArray(list)) throw new Error('Invalid translation list');
      for (const entry of list.slice(0,CANDIDATES)) {
        const result = translation.safeParse(entry);
        if (result.success) cache.set(result.data.seq,result.data);
        else console.warn('[news] invalid cached translation ignored');
      }
    } catch (error) {
      console.warn('[news] malformed translation cache',error instanceof SyntaxError ? 'invalid JSON' : 'invalid list');
    }
  }
  return {cache, value:row?.value};
}

export async function readTranslations(db: D1Database, site: string) {
  return (await cacheSnapshot(db,site)).cache;
}

export function translationInput({item,seq}: NewsCandidate) {
  const raw = (item.brief || item.body || '').replace(/https?:\/\/\S+/g,'').replace(/&amp;/gi,'&').replace(/\s+/g,' ').trim();
  // Feed summaries can end mid-sentence. Keep the opening facts, never a dangling fragment.
  const prefix = raw.slice(0,400);
  const sentences = prefix.match(/.*?(?:[。！？]|[.!?](?=\s|$))/gu);
  const brief = sentences?.slice(0,2).join('').trim() ||
    (raw.length <= 400 && !/\.{3}$|…$/.test(raw) ? raw : '');
  const name = item.title.match(/^([A-Za-z][\w.-]+)\s+[–—-]\s/)?.[1];
  const preserve: string[] = item.title.match(/[\w.-]+\/[\w.-]+|\bv?\d+(?:\.\d+)+\b|\b(?:[a-z]+[A-Z][A-Za-z]+|[A-Z][a-z]+[A-Z][A-Za-z]+)\b/g) || [];
  if (name) preserve.push(name);
  const column = item.title.match(/^(?:Show|Ask|Launch) HN:/)?.[0];
  if (column) preserve.push(column);
  return {seq, id:item.id, preserve, target:item.locale === 'zh' ? 'en' as const : 'zh' as const,
    title:item.title, brief};
}

export function validTranslation(candidate: NewsCandidate, result: Translation) {
  const input = translationInput(candidate);
  if (input.seq !== result.seq || input.id !== result.id || input.target !== result.target) return false;
  const text = result.title + ' ' + result.brief;
  if (textLocale(result.title,'') !== result.target ||
      (result.brief && textLocale(result.brief,'') !== result.target) ||
      /https?:\/\/|<[^>]+>|(.)\1{6}|(.{4,40})\2{3}/iu.test(text)) return false;
  if (result.target === 'zh' && !/\p{Script=Han}/u.test(result.title) && result.title !== input.title) return false;
  if (result.title === input.title && (!result.brief || result.brief === input.brief)) return false;
  const numbers = (s:string) => (s.match(/\d+(?:\.\d+)*/g) || []).sort().join('|');
  if (numbers(input.title) !== numbers(result.title) || numbers(input.brief) !== numbers(result.brief)) return false;
  if (input.preserve.some(token => !result.title.includes(token))) return false;
  if (Boolean(result.brief) !== Boolean(input.brief)) return false;
  if (result.target === 'en' && /\p{Script=Han}/u.test(text)) return false;
  return true;
}

export function localizedNews(candidate: NewsCandidate, cache: Cache, locale: OssNewsLocale): OssNewsView | undefined {
  const {item,seq} = candidate;
  if (item.locale === locale) return item;
  const result = cache.get(seq);
  if (!result || !validTranslation(candidate,result)) return;
  // Translations are explicitly labelled short editions. Never attach untranslated copy or opinions.
  return {...item, locale, translatedFrom:item.locale, originalTitle:item.title, title:result.title, brief:result.brief,
    body:undefined, opinion:'', note:'', editorial:false, headline:false, badge:'', tags:[]};
}

export async function persistTranslations(db: D1Database, site: string, candidates: NewsCandidate[], incoming: Translation[]) {
  const {cache:previous,value} = await cacheSnapshot(db,site);
  const received = new Map(incoming.map(t => [t.seq,t]));
  let accepted = 0;
  const next: Translation[] = [];
  for (const candidate of candidates) {
    const result = received.get(candidate.seq);
    if (result && validTranslation(candidate,result)) {
      next.push(result);
      accepted++;
    } else {
      const cached = previous.get(candidate.seq);
      if (cached && validTranslation(candidate,cached)) next.push(cached);
    }
  }
  if (!accepted) return {accepted:0, rejected:incoming.length};
  const written = await db.prepare(
    'INSERT INTO system_settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP WHERE system_settings.value IS ?'
  ).bind(key(site),JSON.stringify(next),value ?? null).run();
  if (!written.success || written.meta.changes !== 1) throw new Error('Translation cache update failed');
  return {accepted, rejected:incoming.length-accepted};
}
