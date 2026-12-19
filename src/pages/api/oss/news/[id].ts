import type { APIRoute } from 'astro';
import { getOssNewsDetail, type OssNewsLocale } from '../../../../lib/server/ossStore';
import { json } from '../../../../lib/server/http';

const ID_PATTERN = /^[a-zA-Z0-9._:-]{1,128}$/;

/** 单条新闻详情（含正文与全部引用）；只返回当前站点语言环境的未撤回项。 */
export const GET: APIRoute = async ({ locals, params, url }) => {
  const id = String(params.id || '').trim();
  if (!ID_PATTERN.test(id)) {
    return json({ ok: false, error: 'invalid_id' }, 400);
  }
  const lang: OssNewsLocale = url.searchParams.get('lang') === 'en' ? 'en' : 'zh';
  try {
    const item = await getOssNewsDetail(locals.env, id, lang);
    if (!item) return json({ ok: false, error: 'not_found' }, 404);
    return json(
      { ok: true, item },
      200,
      { 'Cache-Control': 'public, max-age=60, stale-while-revalidate=300' },
    );
  } catch (error) {
    console.error('[oss/news] detail load failed', error);
    return json({ ok: false, error: 'detail_unavailable' }, 500);
  }
};
