import type { APIRoute } from 'astro';
import { getFeedInboxSummary, inboxErrorResponse } from '../../../../lib/server/bandIntelligence';
import { json, requireAdmin } from '../../../../lib/server/http';

import { translationCandidates } from '../../../../lib/server/ossStore';
import { readTranslations, validTranslation } from '../../../../lib/server/newsTranslations';

async function publication(env: CloudflareEnv) {
  if (!env.DB) return null;
  const {site,candidates,received,excluded} = await translationCandidates(env);
  const translations = await readTranslations(env.DB,site);
  const stats = {received,excluded,filtered:received-candidates.length,zh:0,en:0,translated:0,pending:0,invalid:0,
    paused:env.NIUX_NEWS_TRANSLATION_READ === 'false'};
  for (const entry of candidates) {
    stats[entry.item.locale]++;
    const saved = translations.get(entry.seq);
    if (!saved) stats.pending++;
    else if (!validTranslation(entry,saved)) stats.invalid++;
    else stats.translated++;
  }
  return stats;
}

export const GET: APIRoute = async (ctx) => {
  const { response } = requireAdmin(ctx);
  if (response) return response;

  try {
    const summary = await getFeedInboxSummary(ctx.locals.env);
    const news = await publication(ctx.locals.env).catch(error=>{
      console.error('[news] publication summary unavailable',error);
      return null;
    });
    return json({ok:true,...summary,news},200,{'Cache-Control':'no-store'});
  } catch (error) {
    return inboxErrorResponse(error);
  }
};
