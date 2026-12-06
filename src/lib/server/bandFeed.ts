import type { BandFeedSelfCheckResult } from '../../types';
import { getBandFeedSettings, type StoredBandFeedSettings } from './bandConfig';

async function bandFeedFetch(
  env: CloudflareEnv,
  cfg: StoredBandFeedSettings,
  path: string,
  init?: RequestInit
): Promise<{ res: Response; via: 'service_binding' | 'https' }> {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const headers = new Headers(init?.headers || {});
  if (cfg.token) headers.set('Authorization', `Bearer ${cfg.token}`);
  if (cfg.siteId) headers.set('X-Site-Id', cfg.siteId);
  if (!headers.has('Accept')) headers.set('Accept', 'application/json');

  if (env.BAND_FEED) {
    const res = await env.BAND_FEED.fetch(`https://band-feed.internal${cleanPath}`, {
      ...init,
      headers,
    });
    return { res, via: 'service_binding' };
  }

  if (!cfg.baseUrl) {
    throw new Error('Band Feed Base URL is not configured.');
  }

  const url = `${cfg.baseUrl.replace(/\/+$/, '')}${cleanPath}`;
  const res = await fetch(url, {
    ...init,
    headers,
    redirect: 'error',
  });
  return { res, via: 'https' };
}

export async function runBandFeedSelfCheck(env: CloudflareEnv): Promise<BandFeedSelfCheckResult> {
  const cfg = await getBandFeedSettings(env);
  const checkedAt = new Date().toISOString();

  if (!env.BAND_FEED && !cfg.baseUrl) {
    return {
      ok: false,
      via: 'unconfigured',
      error: '尚未配置 Band Feed Base URL 或 Service Binding',
      checkedAt,
    };
  }
  if (!cfg.token) {
    return {
      ok: false,
      via: env.BAND_FEED ? 'service_binding' : 'https',
      error: '尚未配置 Band Feed Tenant Token (sk_bf_...)',
      checkedAt,
    };
  }

  try {
    const { res, via } = await bandFeedFetch(env, cfg, '/v1/selfcheck', { method: 'GET' });
    const data = (await res.json().catch(() => ({}))) as Record<string, any>;
    if (!res.ok) {
      return {
        ok: false,
        via,
        error: data?.error || data?.message || `HTTP ${res.status}`,
        checkedAt,
      };
    }

    return {
      ok: Boolean(data.ok ?? true),
      via,
      tenant: data.tenant?.name || data.tenant || cfg.siteId,
      siteId: data.siteId || cfg.siteId,
      scopes: Array.isArray(data.scopes) ? data.scopes : [],
      quota: data.quota || undefined,
      sourcesCount: typeof data.sourcesCount === 'number' ? data.sourcesCount : undefined,
      warnings: Array.isArray(data.warnings) ? data.warnings : [],
      checkedAt,
    };
  } catch (err: any) {
    return {
      ok: false,
      via: env.BAND_FEED ? 'service_binding' : 'https',
      error: err?.message || 'Band Feed 连通性检测失败',
      checkedAt,
    };
  }
}

export interface BandFeedChatOptions {
  modelGroup?: 'text.fast' | 'text.quality';
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  temperature?: number;
  maxTokens?: number;
  jsonMode?: boolean;
}

export async function bandFeedChatCompletion(
  env: CloudflareEnv,
  options: BandFeedChatOptions
): Promise<{ content: string; model?: string; via: 'service_binding' | 'https' }> {
  const cfg = await getBandFeedSettings(env);
  if (!cfg.token) {
    throw new Error('Band Feed Token is not configured.');
  }

  const payload: Record<string, unknown> = {
    model: options.modelGroup || 'text.fast',
    messages: options.messages,
    temperature: options.temperature ?? 0.3,
    max_tokens: options.maxTokens ?? 800,
  };
  if (options.jsonMode) {
    payload.response_format = { type: 'json_object' };
  }

  const { res, via } = await bandFeedFetch(env, cfg, '/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, any>;
  if (!res.ok) {
    throw new Error(data?.error?.message || data?.error || `Band Feed AI HTTP ${res.status}`);
  }

  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== 'string') {
    throw new Error('Empty completion content from Band Feed AI');
  }

  return { content, model: data?.model, via };
}

async function hmacSha256Verify(keyBytes: Uint8Array, message: string, sigBytes: Uint8Array): Promise<boolean> {
  const keyBuf = keyBytes.buffer.slice(keyBytes.byteOffset, keyBytes.byteOffset + keyBytes.byteLength) as ArrayBuffer;
  const sigBuf = sigBytes.buffer.slice(sigBytes.byteOffset, sigBytes.byteOffset + sigBytes.byteLength) as ArrayBuffer;
  const cryptoKey = await crypto.subtle.importKey('raw', keyBuf, { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  return crypto.subtle.verify('HMAC', cryptoKey, sigBuf, new TextEncoder().encode(message));
}

function decodeBase64Bytes(b64: string): Uint8Array | null {
  try {
    const bin = atob(b64);
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

export async function verifyBandFeedWebhookSignature(
  secret: string,
  webhookId: string,
  webhookTimestamp: string,
  webhookSignature: string,
  rawBody: string
): Promise<boolean> {
  const cleanSecret = secret.trim();
  if (!cleanSecret || !webhookId || !webhookTimestamp || !webhookSignature) return false;

  const tsSec = Number(webhookTimestamp);
  const nowSec = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(tsSec) || Math.abs(nowSec - tsSec) > 300) {
    return false;
  }

  const signedContent = `${webhookId}.${webhookTimestamp}.${rawBody}`;
  const sigEntries = webhookSignature
    .split(/\s+/)
    .map((part) => part.trim())
    .filter((part) => part.startsWith('v1,'))
    .map((part) => part.slice(3));

  if (sigEntries.length === 0) return false;

  const utf8Key = new TextEncoder().encode(cleanSecret);
  const base64Key = cleanSecret.startsWith('whsec_') ? decodeBase64Bytes(cleanSecret.slice(6)) : null;

  for (const sigB64 of sigEntries) {
    const sigBytes = decodeBase64Bytes(sigB64);
    if (!sigBytes) continue;
    if (await hmacSha256Verify(utf8Key, signedContent, sigBytes)) return true;
    if (base64Key && (await hmacSha256Verify(base64Key, signedContent, sigBytes))) return true;
  }

  return false;
}
