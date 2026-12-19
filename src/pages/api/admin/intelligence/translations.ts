import type { APIRoute } from 'astro';
import { isValidCronBearer, json } from '../../../../lib/server/http';
import { translationCandidates } from '../../../../lib/server/ossStore';
import { persistTranslations, readTranslations, submission, translationInput, validTranslation } from '../../../../lib/server/newsTranslations';

export const POST: APIRoute = async ({ request, locals }) => {
  const env = locals.env;
  if (!isValidCronBearer(request, env)) return json({ok:false,code:'CRON_REQUIRED'},403);
  if (!env.DB) return json({ok:false,code:'DB_REQUIRED'},503);
  const raw = await request.text();
  if (raw.length > 500000) return json({ok:false,code:'PAYLOAD_TOO_LARGE'},413);
  try {
    const body = JSON.parse(raw);
    const {site,candidates} = await translationCandidates(env);
    if (body?.plan === true) {
      const cache = await readTranslations(env.DB,site);
      const items = candidates.filter(c => {
        const saved = cache.get(c.seq);
        return c.item.url && (!saved || !validTranslation(c,saved));
      }).map(translationInput);
      return json({ok:true,site,items},200,{'Cache-Control':'no-store'});
    }
    const parsed = submission.safeParse(body);
    if (!parsed.success) return json({ok:false,code:'INVALID_TRANSLATIONS'},400);
    if (parsed.data.site !== site) return json({ok:false,code:'SITE_CHANGED'},409);
    const result = await persistTranslations(env.DB,site,candidates,parsed.data.items);
    return json({ok:true,applied:result.accepted,withheld:result.rejected});
  } catch (error) {
    if (error instanceof SyntaxError) return json({ok:false,code:'INVALID_JSON'},400);
    console.error('[news] translation sync failed',error);
    return json({ok:false,code:'TRANSLATION_SYNC_FAILED'},503);
  }
};
