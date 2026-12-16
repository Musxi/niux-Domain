import type { APIRoute } from 'astro';
import { getOssHomeData } from '../../../lib/server/ossStore';
import { buildTerminalClientData } from '../../../lib/terminalClientData';
import { json } from '../../../lib/server/http';

/** 公共站内搜索/收藏抽屉使用的公开项目与头条数据（只读，不含后台字段）。 */
export const GET: APIRoute = async ({ locals }) => {
  const data = await getOssHomeData(locals.env);
  return json(
    { ok: true, ...buildTerminalClientData(data, 'zh') },
    200,
    { 'Cache-Control': 'public, max-age=60, stale-while-revalidate=300' },
  );
};
