import { Validators } from '../../utils/validators';
import { isPreviewAuthAllowed, ServerValidators } from './security';

export interface EdgeSyncResult {
  syncStatus: 'synced' | 'pending' | 'failed';
  cfRecordId: string | null;
  syncNote: string;
  error?: string;
}

export function isRedirectSelfLoop(fqdn: string, targetUrl: string): boolean {
  try {
    const parsed = new URL(targetUrl.trim());
    return parsed.hostname.toLowerCase() === fqdn.trim().toLowerCase();
  } catch {
    return true;
  }
}

export async function verifyCaptchaToken(
  env: CloudflareEnv,
  provider: 'turnstile' | 'hcaptcha',
  token?: string,
  remoteIp?: string | null
): Promise<{ valid: boolean; error?: string }> {
  const secret =
    provider === 'hcaptcha' ? env.HCAPTCHA_SECRET_KEY?.trim() : env.TURNSTILE_SECRET_KEY?.trim();

  if (!secret) {
    if (!isPreviewAuthAllowed(env)) {
      return { valid: false, error: 'Captcha secret key is not configured on server.' };
    }
    return { valid: true };
  }

  if (!token || typeof token !== 'string' || !token.trim()) {
    return { valid: false, error: 'Human verification token is required.' };
  }

  try {
    const verifyUrl =
      provider === 'hcaptcha'
        ? 'https://hcaptcha.com/siteverify'
        : 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

    const form = new URLSearchParams();
    form.set('secret', secret);
    form.set('response', token.trim());
    if (remoteIp) form.set('remoteip', remoteIp);

    const res = await fetch(verifyUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    const data: any = await res.json();
    if (data?.success) return { valid: true };
    return { valid: false, error: 'Human verification failed. Please retry.' };
  } catch (err) {
    console.error('Captcha verification failed:', err);
    return { valid: false, error: 'Captcha verification service temporarily unavailable.' };
  }
}

export async function syncRecordToEdge(
  env: CloudflareEnv,
  cfZoneId: string | undefined,
  fqdn: string,
  record: {
    type: string;
    value: string;
    ttl: number;
    proxied: boolean;
    priority?: number | null;
    cfRecordId?: string | null;
  },
  overrideToken?: string
): Promise<EdgeSyncResult> {
  const targetZoneId = cfZoneId?.trim() || env.CF_ZONE_ID?.trim();
  const apiToken = overrideToken?.trim() || env.CF_API_TOKEN?.trim();
  const cleanValue = record.value.trim();

  if (record.type === 'REDIRECT') {
    if (!ServerValidators.isSafeHttpUrl(cleanValue) || isRedirectSelfLoop(fqdn, cleanValue)) {
      return {
        syncStatus: 'failed',
        cfRecordId: null,
        syncNote: 'redirect_invalid_or_loop',
        error: 'Redirect target must be a valid HTTP/HTTPS URL and cannot point back to itself.',
      };
    }

    if (env.REDIRECTS_KV) {
      try {
        await env.REDIRECTS_KV.put(
          `redirect:${fqdn.toLowerCase()}`,
          JSON.stringify({ target: cleanValue, updatedAt: new Date().toISOString() })
        );
        return { syncStatus: 'synced', cfRecordId: null, syncNote: 'kv_synced' };
      } catch (kvErr: any) {
        return {
          syncStatus: 'failed',
          cfRecordId: null,
          syncNote: 'kv_failed',
          error: kvErr?.message || 'Failed to write REDIRECTS_KV',
        };
      }
    }

    return { syncStatus: 'synced', cfRecordId: null, syncNote: 'edge_preview_synced' };
  }

  if (record.type === 'AAAA' && !Validators.isValidIPv6(cleanValue)) {
    return {
      syncStatus: 'failed',
      cfRecordId: record.cfRecordId || null,
      syncNote: 'invalid_ipv6',
      error: 'AAAA record must be a valid public IPv6 address.',
    };
  }

  if (!apiToken || !targetZoneId) {
    // In local preview without CF credentials, simulate clean synced state when no D1 is bound;
    // in production D1 without credentials, mark pending with clear note.
    if (!env.DB) {
      return { syncStatus: 'synced', cfRecordId: record.cfRecordId || `cf_sim_${Date.now()}`, syncNote: 'preview_synced' };
    }
    return {
      syncStatus: 'pending',
      cfRecordId: record.cfRecordId || null,
      syncNote: 'cf_credentials_missing',
      error: !apiToken
        ? 'CF_API_TOKEN is not configured in server secrets'
        : 'Cloudflare Zone ID is not configured for this suffix',
    };
  }

  try {
    const baseUrl = `https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(targetZoneId)}/dns_records`;
    const headers = {
      Authorization: `Bearer ${apiToken}`,
      'Content-Type': 'application/json',
    };

    let content = cleanValue;
    let priority = record.priority ?? undefined;
    if (record.type === 'MX') {
      const parts = cleanValue.split(/\s+/);
      if (parts.length === 2 && !Number.isNaN(Number(parts[0]))) {
        priority = Number(parts[0]);
        content = parts[1];
      } else if (priority === undefined) {
        priority = 10;
      }
    }

    const payload: Record<string, any> = {
      type: record.type,
      name: fqdn,
      content,
      ttl: record.proxied ? 1 : record.ttl || 300,
    };
    if (Validators.canProxyRecordType(record.type as any) || ServerValidators.canProxyRecordType(record.type as any)) {
      payload.proxied = record.proxied;
    }
    if (record.type === 'MX' && priority !== undefined) {
      payload.priority = priority;
    }

    if (record.cfRecordId) {
      const updateRes = await fetch(`${baseUrl}/${encodeURIComponent(record.cfRecordId)}`, {
        method: 'PUT',
        headers,
        body: JSON.stringify(payload),
      });
      const updateData: any = await updateRes.json().catch(() => ({}));
      if (updateData.success && updateData.result?.id) {
        return { syncStatus: 'synced', cfRecordId: updateData.result.id, syncNote: 'cloudflare_updated' };
      }
    }

    const createRes = await fetch(baseUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const createData: any = await createRes.json().catch(() => ({}));
    if (!createData.success || !createData.result?.id) {
      throw new Error(createData.errors?.[0]?.message || `Cloudflare HTTP ${createRes.status}`);
    }
    return { syncStatus: 'synced', cfRecordId: createData.result.id, syncNote: 'cloudflare_created' };
  } catch (err: any) {
    return {
      syncStatus: 'failed',
      cfRecordId: record.cfRecordId || null,
      syncNote: 'cloudflare_failed',
      error: err?.message || 'Cloudflare DNS API sync failed',
    };
  }
}

export async function revokeRecordFromEdge(
  env: CloudflareEnv,
  cfZoneId: string | undefined,
  fqdn: string,
  record: { type: string; cfRecordId?: string | null },
  overrideToken?: string
): Promise<{ ok: boolean; error?: string }> {
  const targetZoneId = cfZoneId?.trim() || env.CF_ZONE_ID?.trim();
  const apiToken = overrideToken?.trim() || env.CF_API_TOKEN?.trim();

  if (record.type === 'REDIRECT') {
    if (env.REDIRECTS_KV) {
      try {
        await env.REDIRECTS_KV.delete(`redirect:${fqdn.toLowerCase()}`);
      } catch (err: any) {
        return { ok: false, error: err?.message || 'KV delete failed' };
      }
    }
    return { ok: true };
  }

  if (record.cfRecordId && apiToken && targetZoneId) {
    try {
      const res = await fetch(
        `https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(targetZoneId)}/dns_records/${encodeURIComponent(record.cfRecordId)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${apiToken}` },
        }
      );
      if (!res.ok && res.status !== 404) {
        const payload: any = await res.json().catch(() => ({}));
        return { ok: false, error: payload?.errors?.[0]?.message || `Cloudflare HTTP ${res.status}` };
      }
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Cloudflare delete request failed' };
    }
  }

  return { ok: true };
}

export async function testCloudflareZone(
  env: CloudflareEnv,
  zoneId?: string,
  overrideToken?: string
): Promise<{ ok: boolean; zoneName?: string; status?: string; error?: string }> {
  const targetZoneId = zoneId?.trim() || env.CF_ZONE_ID?.trim();
  const apiToken = overrideToken?.trim() || env.CF_API_TOKEN?.trim();
  if (!apiToken) {
    if (!env.DB && targetZoneId) {
      return {
        ok: true,
        zoneName: `preview-zone (${targetZoneId.slice(0, 8)}...)`,
        status: 'active (preview mode)',
      };
    }
    return { ok: false, error: 'CF_API_TOKEN 未配置在服务端环境变量中。' };
  }
  if (!targetZoneId) {
    return { ok: false, error: '请填写 Cloudflare Zone ID 或配置默认环境变量 CF_ZONE_ID。' };
  }

  try {
    const res = await fetch(
      `https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(targetZoneId)}`,
      { headers: { Authorization: `Bearer ${apiToken}` } }
    );
    const data: any = await res.json().catch(() => ({}));
    if (res.ok && data?.success && data?.result) {
      return { ok: true, zoneName: data.result.name, status: data.result.status };
    }
    return { ok: false, error: data?.errors?.[0]?.message || `Cloudflare HTTP ${res.status}` };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Unable to reach Cloudflare API' };
  }
}
