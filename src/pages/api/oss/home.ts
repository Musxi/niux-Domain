import type { APIRoute } from 'astro';
import { getOssHomeData, type OssNewsLocale } from '../../../lib/server/ossStore';
import { buildTerminalClientData } from '../../../lib/terminalClientData';
import { json } from '../../../lib/server/http';

/** 公共站内搜索/收藏抽屉使用的公开项目与头条数据（只读，不含后台字段）。 */
export const GET: APIRoute = async ({ locals, url }) => {
  const lang: OssNewsLocale = url.searchParams.get('lang') === 'en' ? 'en' : 'zh';
  const data = await getOssHomeData(locals.env, lang);
  return json(
    { ok: true, ...buildTerminalClientData(data, lang) },
    200,
    { 'Cache-Control': 'public, max-age=60, stale-while-revalidate=300' },
  );
};
