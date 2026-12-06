import type { APIRoute } from 'astro';
import { verifyAndRecordLogoutToken } from '../../../../lib/server/bandAuth';
import { errorJson, json } from '../../../../lib/server/http';
import { ServerStore } from '../../../../lib/server/store';

export const POST: APIRoute = async ({ request, locals }) => {
  try {
    const raw = await request.text();
    const params = new URLSearchParams(raw);
    const logoutToken = params.get('logout_token') || '';
    if (!logoutToken) {
      return errorJson('Missing logout_token', 400);
    }

    const { sub, sid } = await verifyAndRecordLogoutToken(locals.env, locals.origin, logoutToken);
    await ServerStore.logAudit(
      locals.env,
      'Band Auth Back-Channel Logout',
      sub,
      'info',
      `Revoked session${sid ? ` (${sid})` : 's'} via backchannel logout`
    );

    return json({ ok: true });
  } catch (err: any) {
    return errorJson(err?.message || 'Invalid logout_token', 400);
  }
};
