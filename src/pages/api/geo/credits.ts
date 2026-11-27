import type { APIRoute } from 'astro';
import type { Language } from '../../../types';
import { normalizeGeoTierId } from '../../../lib/geo/registry';
import { assertCsrf, errorJson, json, readJsonBody, requireAuth } from '../../../lib/server/http';
import { ServerStore } from '../../../lib/server/store';

export const POST: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;

  const { user, response } = requireAuth(ctx);
  if (response || !user) return response!;

  const body = await readJsonBody<{
    action?: 'claim_free' | 'upgrade_tier' | 'buy_pack';
    tierId?: string;
    packId?: string;
    lang?: Language;
  }>(ctx.request);

  const env = ctx.locals.env;
  const lang: Language = body.lang === 'en' ? 'en' : 'zh';

  if (body.action === 'claim_free') {
    const res = await ServerStore.claimFreeMonthlyGeoCredits(env, user);
    if (!res.ok) {
      return errorJson(res.error, 400);
    }
    return json({
      ok: true,
      action: 'claim_free',
      granted: res.granted,
      wallet: res.wallet,
      ledgerEntry: res.ledgerEntry,
    });
  }

  if (body.action === 'upgrade_tier') {
    const rawTier = String(body.tierId || '').trim().toLowerCase();
    if (!rawTier || !['free', 'pro', 'enterprise', 'growth', 'flagship'].includes(rawTier)) {
      return errorJson('请选择有效的会员订阅档位。', 400);
    }
    const tierId = normalizeGeoTierId(rawTier);
    try {
      const res = await ServerStore.upgradeGeoTier(env, user, tierId, lang);
      return json({
        ok: true,
        action: 'upgrade_tier',
        tierId,
        wallet: res.wallet,
        ledgerEntry: res.ledgerEntry,
        order: res.order,
      });
    } catch (err: any) {
      return errorJson(err?.message || '切换订阅方案失败。', 400);
    }
  }

  if (body.action === 'buy_pack') {
    const packId = String(body.packId || '').trim();
    if (!packId) {
      return errorJson('请选择有效的积分加油包。', 400);
    }
    try {
      const res = await ServerStore.purchaseGeoCreditPack(env, user, packId, lang);
      return json({
        ok: true,
        action: 'buy_pack',
        packId,
        wallet: res.wallet,
        ledgerEntry: res.ledgerEntry,
        order: res.order,
      });
    } catch (err: any) {
      return errorJson(err?.message || '购入积分包失败。', 400);
    }
  }

  return errorJson('不支持的积分操作类型。', 400);
};
