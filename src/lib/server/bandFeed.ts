import type { BandFeedSelfCheckResult } from '../../types';
import { getBandFeedSettings, type StoredBandFeedSettings } from './bandConfig';

export interface BandFeedGroundingCitation {
  url: string;
  title: string;
}

export class BandFeedError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 502) {
    super(message);
    this.name = 'BandFeedError';
    this.code = code;
    this.status = status;
  }
}

export async function getConfiguredBandFeed(env: CloudflareEnv): Promise<StoredBandFeedSettings | null> {
  const cfg = await getBandFeedSettings(env);
  const hasTransport = Boolean(env.BAND_FEED || cfg.baseUrl.trim());
  const hasToken = Boolean(cfg.token.trim());
  return hasTransport && hasToken && cfg.aiEnabled !== false ? cfg : null;
}

export async function isBandFeedConfigured(env: CloudflareEnv): Promise<boolean> {
  return (await getConfiguredBandFeed(env)) !== null;
}

const MAX_FEED_BYTES = 1024 * 1024;

function parseFeedResponse(res: Response, text: string): Record<string, any> {
  try {
    const data = JSON.parse(text);
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
  }
  // Plain-text HTTP errors are mapped by status and upstream error code.
  if (!res.ok) return {};
  throw new BandFeedError('BAND_FEED_INVALID_RESPONSE', 'Band Feed returned invalid JSON.');
}

async function bandFeedFetch(
  env: CloudflareEnv,
  cfg: StoredBandFeedSettings,
  path: string,
  init?: RequestInit,
  timeoutMs?: number
): Promise<{ res: Response; rawText: string; via: 'service_binding' | 'https' }> {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const headers = new Headers(init?.headers || {});
  if (cfg.token) headers.set('Authorization', `Bearer ${cfg.token}`);
  if (cfg.siteId) headers.set('X-Site-Id', cfg.siteId);
  if (!headers.has('Accept')) headers.set('Accept', 'application/json');

  const controller = new AbortController();
  const effectiveTimeout = Math.max(1000, Math.min(30000, timeoutMs ?? 15000));
  const binding = env.BAND_FEED;
  if (!binding && !cfg.baseUrl) {
    throw new BandFeedError('BAND_FEED_UNCONFIGURED', 'Band Feed Base URL is not configured.', 503);
  }
  const timeoutError = new BandFeedError('BAND_FEED_TIMEOUT', `Band Feed request timed out after ${effectiveTimeout}ms.`, 504);
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  const cancelBody = () => {
    void reader?.cancel().catch((err) => console.warn('Band Feed response cancellation failed', err));
  };
  let timer: ReturnType<typeof setTimeout>;
  // Some service bindings do not observe the AbortSignal. Bound the caller as well as the transport.
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(timeoutError);
      controller.abort();
      cancelBody();
    }, effectiveTimeout);
  });
  const request = async () => {
    const opts = { ...init, headers, signal: controller.signal };
    const res = binding
      ? await binding.fetch(`https://band-feed.internal${cleanPath}`, opts)
      : await fetch(`${cfg.baseUrl.replace(/\/+$/, '')}${cleanPath}`, { ...opts, redirect: 'error' });
    reader = res.body?.getReader();
    if (controller.signal.aborted) {
      cancelBody();
      throw timeoutError;
    }
    const decoder = new TextDecoder();
    let rawText = '';
    let bytes = 0;
    while (reader && !controller.signal.aborted) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_FEED_BYTES) {
        cancelBody();
        throw new BandFeedError('BAND_FEED_RESPONSE_TOO_LARGE', 'Band Feed response exceeds 1 MiB.');
      }
      rawText += decoder.decode(value, { stream: true });
    }
    rawText += decoder.decode();
    return { res, rawText, via: binding ? 'service_binding' as const : 'https' as const };
  };
  try {
    return await Promise.race([request(), deadline]);
  } catch (err: any) {
    if (err instanceof BandFeedError) throw err;
    if (err?.name === 'AbortError') {
      throw timeoutError;
    }
    throw new BandFeedError('BAND_FEED_NETWORK_ERROR', err?.message || 'Band Feed network request failed.', 502);
  } finally {
    clearTimeout(timer!);
  }
}

/**
 * Server-side Feed API transport for product integrations that do not depend
 * on the AI feature switch. It keeps the same bounded response and timeout
 * guarantees as the AI client.
 */
export async function bandFeedApiFetch(
  env: CloudflareEnv,
  path: string,
  init?: RequestInit,
  timeoutMs?: number
): Promise<{ res: Response; rawText: string; via: 'service_binding' | 'https' }> {
  const cfg = await getBandFeedSettings(env);
  if (!cfg.token || (!env.BAND_FEED && !cfg.baseUrl)) {
    throw new BandFeedError('BAND_FEED_UNCONFIGURED', 'Band Feed connection is not configured.', 503);
  }
  return bandFeedFetch(env, cfg, path, init, timeoutMs);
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
    const { res, via, rawText } = await bandFeedFetch(env, cfg, '/v1/selfcheck', { method: 'GET' }, 8000);
    const data = parseFeedResponse(res, rawText);
    if (!res.ok || data.ok !== true) {
      return {
        ok: false,
        via,
        error: data?.error?.message || data?.message || (typeof data.error === 'string' ? data.error : '') || (res.ok ? 'Band Feed 自检未确认成功' : `HTTP ${res.status}`),
        checkedAt,
      };
    }

    return {
      ok: true,
      via,
      platformVersion: typeof data.platformVersion === 'string' ? data.platformVersion : undefined,
      tenant: data.tenantName || data.tenant?.name || (typeof data.tenant === 'string' ? data.tenant : cfg.siteId),
      siteId: data.siteId || cfg.siteId,
      scopes: Array.isArray(data.scopes) ? data.scopes : [],
      quota: data.quota ? {
        dailyLimit: data.quota.dailyLimit,
        dailyUsed: data.quota.usedToday ?? data.quota.dailyUsed,
        remaining: data.quota.remainingToday ?? data.quota.remaining,
      } : undefined,
      sourcesCount: typeof data.sources?.total === 'number' ? data.sources.total : data.sourcesCount,
      warnings: Array.isArray(data.recommendations) ? data.recommendations : (Array.isArray(data.warnings) ? data.warnings : []),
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
  webSearch?: boolean;
  timeoutMs?: number;
}

export interface BandFeedChatResult {
  content: string;
  model?: string;
  via: 'service_binding' | 'https';
  citations?: BandFeedGroundingCitation[];
  latencyMs: number;
}

export function extractUpstreamErrorCode(
  data: Record<string, any>,
  status: number,
  rawMessage = ''
): string {
  const candidates = [
    data?.error?.code,
    data?.code,
    typeof data?.error === 'string' ? data.error : '',
  ];
  for (const c of candidates) {
    if (typeof c === 'string') {
      const clean = c.trim();
      if (/^[A-Z0-9_]{3,64}$/.test(clean)) {
        return clean;
      }
      if (/^[a-z][a-z0-9_]{2,63}$/.test(clean)) {
        return clean.toUpperCase();
      }
    }
  }
  const msg = String(data?.error?.message || data?.message || data?.error || rawMessage || '');
  if (/WEB_SEARCH_UNSUPPORTED/i.test(msg)) return 'WEB_SEARCH_UNSUPPORTED';
  if (/TENANT_DAILY_LIMIT_EXCEEDED/i.test(msg)) return 'TENANT_DAILY_LIMIT_EXCEEDED';
  if (/ALL_CHANNELS_UNAVAILABLE/i.test(msg)) return 'ALL_CHANNELS_UNAVAILABLE';
  if (/GENERATION_DISABLED/i.test(msg)) return 'GENERATION_DISABLED';
  if (/TENANT_INACTIVE/i.test(msg)) return 'TENANT_INACTIVE';
  if (/INSUFFICIENT_SCOPE/i.test(msg)) return 'INSUFFICIENT_SCOPE';
  if (/INVALID_TOKEN/i.test(msg)) return 'INVALID_TOKEN';
  if (/\bUNAUTHORIZED\b/i.test(msg)) return 'UNAUTHORIZED';
  if (status === 429) return 'RATE_LIMITED';
  if (status === 401 || status === 403) return 'BAND_FEED_AUTH_FAILED';
  return `BAND_FEED_HTTP_${status}`;
}

export async function bandFeedChatCompletion(
  env: CloudflareEnv,
  options: BandFeedChatOptions,
  settings?: StoredBandFeedSettings
): Promise<BandFeedChatResult> {
  const started = Date.now();
  const cfg = settings ?? await getBandFeedSettings(env);
  if (!env.BAND_FEED && !cfg.baseUrl.trim()) {
    throw new BandFeedError('BAND_FEED_UNCONFIGURED', 'Band Feed Base URL or Service Binding is not configured.', 503);
  }
  if (!cfg.token.trim()) {
    throw new BandFeedError('BAND_FEED_UNCONFIGURED', 'Band Feed Token is not configured.', 503);
  }
  if (cfg.aiEnabled === false) {
    throw new BandFeedError('BAND_FEED_AI_DISABLED', 'Band Feed AI capability is disabled in settings.', 503);
  }

  const useWebSearch = Boolean(options.webSearch);
  const payload: Record<string, unknown> = {
    model: options.modelGroup || 'text.fast',
    messages: options.messages,
    temperature: options.temperature ?? 0.3,
    max_tokens: options.maxTokens ?? 800,
    web_search: useWebSearch,
  };
  // Never force response_format: json_object when webSearch is enabled (conflicts with Gemini Search Grounding)
  if (options.jsonMode && !useWebSearch) {
    payload.response_format = { type: 'json_object' };
  }

  const { res, via, rawText } = await bandFeedFetch(
    env,
    cfg,
    '/v1/chat/completions',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    options.timeoutMs ?? (useWebSearch ? 18000 : 12000)
  );

  const data = parseFeedResponse(res, rawText);
  if (!res.ok) {
    const code = extractUpstreamErrorCode(data, res.status, rawText.slice(0, 300));
    const message =
      data?.error?.message ||
      data?.message ||
      (typeof data?.error === 'string' ? data.error : '') ||
      rawText.trim().slice(0, 240) ||
      `Band Feed AI HTTP ${res.status}`;
    throw new BandFeedError(code, message, res.status);
  }

  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    throw new BandFeedError('BAND_FEED_EMPTY_CONTENT', 'Empty completion content from Band Feed AI', 502);
  }

  const citations: BandFeedGroundingCitation[] | undefined = Array.isArray(data?.citations)
    ? data.citations
        .filter((c: any) => c && typeof c.url === 'string' && /^https?:\/\//i.test(c.url))
        .map((c: any) => ({
          url: String(c.url).trim(),
          title: typeof c.title === 'string' ? c.title.trim() : '',
        }))
    : undefined;

  return {
    content,
    model: typeof data?.model === 'string' ? data.model : undefined,
    via,
    ...(citations !== undefined ? { citations } : {}),
    latencyMs: Math.max(1, Date.now() - started),
  };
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
