import type { APIRoute } from 'astro';
import type { Language } from '../../../types';
import { normalizeGeoTierId } from '../../../lib/geo/registry';
import { assertCsrf, errorJson, json, readJsonBody, requireAuth } from '../../../lib/server/http';
import { isSimulatedPaymentAllowed } from '../../../lib/server/security';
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
  const config = await ServerStore.getConfig(env);

  if (!config.geoConfig.enabled && user.role !== 'admin') {
    return errorJson(
      lang === 'en'
        ? 'GEO / SEO service is currently paused for maintenance.'
        : 'GEO / SEO 服务当前已暂停维护。',
      503
    );
  }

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
    const currentWallet = await ServerStore.getUserGeoWallet(env, user);
    if (tierId === currentWallet.tier) {
      return errorJson(
        lang === 'en'
          ? tierId === 'free'
            ? 'You are already on the Free tier. Use "Claim Monthly Free" to collect monthly free credits.'
            : 'You are already on this subscription tier.'
          : tierId === 'free'
            ? '当前已处于免费版档位，严禁重复切换刷取积分；每月免费额度请使用「领取本月免费积分」。'
            : '当前已处于该订阅档位，无需重复切换。',
        400
      );
    }

    const tierCfg = config.geoConfig.tiers[tierId];
    const planCfg = config.plans[tierId];
    const effectivePrice = Math.max(
      Number(tierCfg?.priceMonthly || 0),
      Number(tierCfg?.priceCny || 0),
      Number(tierCfg?.priceUsd || 0),
      Number(planCfg?.price || 0),
      Number(planCfg?.priceCny || 0),
      Number(planCfg?.priceUsd || 0)
    );
    if (tierId !== 'free' && effectivePrice > 0 && !isSimulatedPaymentAllowed(env)) {
      return json(
        {
          error:
            lang === 'en'
              ? 'Paid tier upgrades require a verified payment gateway callback or administrator activation in production.'
              : '正式生产环境升级付费套餐需通过已接入的支付网关回调完成，或联系管理员开通。',
          code: 'PAYMENT_GATEWAY_REQUIRED',
        },
        403
      );
    }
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
    const pack = config.geoConfig.creditPacks.find((p) => p.id === packId);
    if (!pack) {
      return errorJson('未找到指定的积分加油包。', 400);
    }
    const packPrice = Math.max(Number(pack.priceUsd || 0), Number(pack.priceCny || 0));
    if (packPrice > 0 && !isSimulatedPaymentAllowed(env)) {
      return json(
        {
          error:
            lang === 'en'
              ? 'Purchasing paid credit packs requires a verified payment gateway callback or administrator activation in production.'
              : '正式生产环境购入付费积分包需通过已接入的支付网关回调完成，或联系管理员开通。',
          code: 'PAYMENT_GATEWAY_REQUIRED',
        },
        403
      );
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
