import { validateAndNormalizeTargetUrl } from '../geo/engine';
import { GAP_WINDOW_DAYS, topicTerms, type GeoGapReport } from '../geo/gaps';
import { readFeedReferenceSite } from './bandConfig';

type Reference = { title: string; url: string; publishedAt: string };
const windowMs = GAP_WINDOW_DAYS * 86400000;

export function geoReferencePreview(title: string, url: string | null, publishedAt: string, now = Date.now()) {
  const date = Date.parse(publishedAt);
  if (!Number.isFinite(date) || date > now || date < now - windowMs ||
      !title?.trim() || title.length > 240 || /[<>\p{Cc}\p{Cf}]/u.test(title) ||
      !url || !/^https:\/\//i.test(url) || /[?#\\\s]/.test(url)) return null;
  const target = validateAndNormalizeTargetUrl(url);
  if (!target.ok || new URL(target.normalizedUrl).port) return null;
  return { title: title.trim(), url: target.normalizedUrl, publishedAt: new Date(date).toISOString() };
}

// Never send customer questions to Feed. Bound work before joining the inbox:
// withdrawn/revised records cannot make a request scan the entire history.
export async function getGeoReferences(env: CloudflareEnv, questions: GeoGapReport['questions']) {
  const matches: Reference[][] = questions.map(() => []);
  if (!questions.length) return matches;
  if (!env.DB) throw new Error('Feed references unavailable');
  const siteId = await readFeedReferenceSite(env);
  const now = Date.now();
  const rows = await env.DB.prepare(`
    WITH recent AS (
      SELECT site_id, change_seq, title, url, published_at AS publishedAt
      FROM geo_feed_references WHERE site_id = ? ORDER BY change_seq DESC LIMIT 60
    )
    SELECT g.title, g.url, g.publishedAt FROM recent g
    JOIN band_feed_inbox i ON i.site_id = g.site_id AND i.change_seq = g.change_seq
    JOIN band_feed_sync_state s ON s.site_id = i.site_id
    WHERE i.lifecycle = 'active' AND i.geo_status = 'approved' AND s.status = 'ok' AND s.has_more = 0
      AND s.last_success_at >= datetime('now', '-12 hours')
      AND g.publishedAt BETWEEN ? AND ?
    ORDER BY g.publishedAt DESC, g.change_seq DESC
  `).bind(siteId, new Date(now - windowMs).toISOString(), new Date(now).toISOString()).all<Reference>();
  if (!rows.success) throw new Error('Feed references unavailable');
  const candidates = rows.results.flatMap(({ title, url, publishedAt }) => {
    const ref = geoReferencePreview(title, url, publishedAt, now);
    return ref ? [{ ref, terms: new Set(topicTerms(ref.title)) }] : [];
  });
  for (const [index, question] of questions.entries()) {
    const terms = topicTerms(question.queryText);
    if (!terms.length) continue;
    const ranked = candidates.map(({ ref, terms: keywords }) => ({
      ref, hits: terms.filter(term => keywords.has(term)).length,
    })).filter(({ hits }) => hits * 2 >= terms.length).sort((a, b) => b.hits - a.hits);
    for (const { ref } of ranked) {
      if (!matches[index].some(item => item.url === ref.url)) matches[index].push(ref);
      if (matches[index].length === 2) break;
    }
  }
  return matches;
}

export type GeoReferenceMatches = Awaited<ReturnType<typeof getGeoReferences>>;
