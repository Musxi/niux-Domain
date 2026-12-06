import type { EdgeSyncResult } from '../cloudflare';

const ALIDNS_HOST = 'alidns.aliyuncs.com';
const ALIDNS_VERSION = '2015-01-09';

export interface AliDnsSignInput {
  accessKeyId: string;
  accessKeySecret: string;
  action: string;
  queryParams?: Record<string, string | number | boolean | undefined | null>;
  body?: string;
  method?: 'POST' | 'GET';
  timestampIso?: string;
  nonce?: string;
  host?: string;
  version?: string;
}

export interface AliDnsSignedRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
  canonicalQueryString: string;
  canonicalRequest: string;
  stringToSign: string;
  signature: string;
  authorization: string;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return bytesToHex(new Uint8Array(digest));
}

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const keyBytes = new TextEncoder().encode(secret);
  const keyBuf = keyBytes.buffer.slice(keyBytes.byteOffset, keyBytes.byteOffset + keyBytes.byteLength) as ArrayBuffer;
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBuf,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode(message));
  return bytesToHex(new Uint8Array(sig));
}

function rfc3986Encode(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) =>
    `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function generateNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

/**
 * Pure Web Crypto signer implementing Alibaba Cloud OpenAPI v3 (ACS3-HMAC-SHA256).
 */
export async function signAliDnsAcs3Request(input: AliDnsSignInput): Promise<AliDnsSignedRequest> {
  const host = input.host?.trim() || ALIDNS_HOST;
  const version = input.version?.trim() || ALIDNS_VERSION;
  const method = (input.method || 'POST').toUpperCase();
  const timestampIso = input.timestampIso || new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const nonce = input.nonce || generateNonce();
  const body = input.body ?? '';
  const hashedRequestPayload = await sha256Hex(body);

  const entries = Object.entries(input.queryParams || {})
    .filter(([, v]) => v !== undefined && v !== null)
    .map(([k, v]) => [k, String(v)] as [string, string])
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

  const canonicalQueryString = entries
    .map(([k, v]) => `${rfc3986Encode(k)}=${rfc3986Encode(v)}`)
    .join('&');

  const headerPairs: Array<[string, string]> = [
    ['host', host],
    ['x-acs-action', input.action],
    ['x-acs-content-sha256', hashedRequestPayload],
    ['x-acs-date', timestampIso],
    ['x-acs-signature-nonce', nonce],
    ['x-acs-version', version],
  ];
  headerPairs.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

  const canonicalHeaders = headerPairs.map(([k, v]) => `${k}:${v.trim()}\n`).join('');
  const signedHeaders = headerPairs.map(([k]) => k).join(';');

  const canonicalRequest = [
    method,
    '/',
    canonicalQueryString,
    canonicalHeaders,
    signedHeaders,
    hashedRequestPayload,
  ].join('\n');

  const stringToSign = `ACS3-HMAC-SHA256\n${await sha256Hex(canonicalRequest)}`;
  const signature = await hmacSha256Hex(input.accessKeySecret, stringToSign);
  const authorization = `ACS3-HMAC-SHA256 Credential=${input.accessKeyId},SignedHeaders=${signedHeaders},Signature=${signature}`;

  const url = canonicalQueryString ? `https://${host}/?${canonicalQueryString}` : `https://${host}/`;

  return {
    url,
    method,
    headers: {
      Host: host,
      'x-acs-action': input.action,
      'x-acs-version': version,
      'x-acs-date': timestampIso,
      'x-acs-signature-nonce': nonce,
      'x-acs-content-sha256': hashedRequestPayload,
      Authorization: authorization,
    },
    body,
    canonicalQueryString,
    canonicalRequest,
    stringToSign,
    signature,
    authorization,
  };
}

function clampAliDnsTtl(ttl: number): number {
  const num = Number(ttl);
  if (!Number.isFinite(num) || num <= 1) return 600;
  return Math.max(600, Math.min(86400, Math.round(num)));
}

function extractRelativeRR(fqdn: string, upstreamZone: string): string {
  const cleanFqdn = fqdn.trim().toLowerCase().replace(/\.+$/, '');
  const cleanZone = upstreamZone.trim().toLowerCase().replace(/\.+$/, '');
  if (!cleanZone || cleanFqdn === cleanZone) return '@';
  const suffix = `.${cleanZone}`;
  if (cleanFqdn.endsWith(suffix)) {
    return cleanFqdn.slice(0, cleanFqdn.length - suffix.length) || '@';
  }
  return cleanFqdn;
}

function parseMxValue(value: string, priority?: number | null): { target: string; priority: number } {
  const parts = value.trim().split(/\s+/);
  if (parts.length === 2 && !Number.isNaN(Number(parts[0]))) {
    return {
      priority: Math.max(1, Math.min(50, Math.round(Number(parts[0])))),
      target: parts[1].replace(/\.+$/, ''),
    };
  }
  const fallback = priority !== undefined && priority !== null ? Number(priority) : 10;
  return {
    priority: Math.max(1, Math.min(50, Math.round(Number.isFinite(fallback) ? fallback : 10))),
    target: value.trim().replace(/\.+$/, ''),
  };
}

async function callAliDnsApi<T = Record<string, any>>(
  accessKeyId: string,
  accessKeySecret: string,
  action: string,
  queryParams: Record<string, string | number | boolean | undefined | null>
): Promise<{ ok: boolean; data?: T; errorCode?: string; errorMessage?: string }> {
  const signed = await signAliDnsAcs3Request({
    accessKeyId,
    accessKeySecret,
    action,
    queryParams,
  });
  const res = await fetch(signed.url, {
    method: signed.method,
    headers: signed.headers,
    signal: AbortSignal.timeout(10000),
  });
  const data = (await res.json().catch(() => ({}))) as T & { Code?: string; Message?: string };
  if (!res.ok || data?.Code) {
    return {
      ok: false,
      errorCode: data?.Code || `HTTP_${res.status}`,
      errorMessage: data?.Message || `AliDNS API HTTP ${res.status}`,
    };
  }
  return { ok: true, data };
}

export async function syncAliDnsRecord(
  env: CloudflareEnv,
  credential: { upstreamZone: string; keyId: string; secret: string },
  fqdn: string,
  record: {
    type: string;
    value: string;
    ttl: number;
    proxied: boolean;
    priority?: number | null;
    cfRecordId?: string | null;
  }
): Promise<EdgeSyncResult> {
  if (record.type === 'REDIRECT') {
    return {
      syncStatus: 'failed',
      cfRecordId: record.cfRecordId || null,
      syncNote: 'alidns_redirect_unsupported',
      error: '阿里云 DNS 接入后缀不支持边缘 302 REDIRECT 记录，请使用 CNAME / A / AAAA 记录。',
    };
  }

  const upstreamZone = credential.upstreamZone.trim().toLowerCase().replace(/\.+$/, '');
  const keyId = credential.keyId.trim();
  const secret = credential.secret.trim();

  if (!upstreamZone || !keyId || !secret) {
    if (!env.DB) {
      return {
        syncStatus: 'synced',
        cfRecordId: record.cfRecordId || `ali_sim_${Date.now()}`,
        syncNote: 'alidns_preview_synced',
      };
    }
    return {
      syncStatus: 'pending',
      cfRecordId: record.cfRecordId || null,
      syncNote: 'alidns_credentials_missing',
      error: '阿里云 DNS 接入凭据（主域名、AccessKeyId 或 AccessKeySecret）未配置完整。',
    };
  }

  const rr = extractRelativeRR(fqdn, upstreamZone);
  const ttl = clampAliDnsTtl(record.ttl);
  let value = record.value.trim();
  let priority: number | undefined;
  if (record.type === 'MX') {
    const parsedMx = parseMxValue(value, record.priority);
    value = parsedMx.target;
    priority = parsedMx.priority;
  }

  try {
    if (record.cfRecordId?.trim()) {
      const existingRecordId = record.cfRecordId.trim();
      const updateRes = await callAliDnsApi<{ RecordId?: string }>(keyId, secret, 'UpdateDomainRecord', {
        RecordId: existingRecordId,
        RR: rr,
        Type: record.type,
        Value: value,
        TTL: ttl,
        ...(priority !== undefined ? { Priority: priority } : {}),
      });
      if (updateRes.ok) {
        return {
          syncStatus: 'synced',
          cfRecordId: updateRes.data?.RecordId || existingRecordId,
          syncNote: 'alidns_updated',
        };
      }
      const errCode = updateRes.errorCode || '';
      if (errCode === 'DomainRecordDuplicate') {
        return {
          syncStatus: 'synced',
          cfRecordId: existingRecordId,
          syncNote: 'alidns_unchanged',
        };
      }
      if (errCode !== 'DomainRecordNotExist' && !errCode.includes('NotExist')) {
        return {
          syncStatus: 'failed',
          cfRecordId: record.cfRecordId || null,
          syncNote: 'alidns_update_failed',
          error: updateRes.errorMessage || 'AliDNS UpdateDomainRecord failed',
        };
      }
    }

    const addRes = await callAliDnsApi<{ RecordId?: string }>(keyId, secret, 'AddDomainRecord', {
      DomainName: upstreamZone,
      RR: rr,
      Type: record.type,
      Value: value,
      TTL: ttl,
      ...(priority !== undefined ? { Priority: priority } : {}),
    });
    if (!addRes.ok || !addRes.data?.RecordId) {
      throw new Error(addRes.errorMessage || 'AliDNS AddDomainRecord failed');
    }

    return {
      syncStatus: 'synced',
      cfRecordId: String(addRes.data.RecordId),
      syncNote: 'alidns_created',
    };
  } catch (err: any) {
    return {
      syncStatus: 'failed',
      cfRecordId: record.cfRecordId || null,
      syncNote: 'alidns_failed',
      error: err?.message || 'AliDNS API sync failed',
    };
  }
}

export async function revokeAliDnsRecord(
  env: CloudflareEnv,
  credential: { upstreamZone: string; keyId: string; secret: string },
  _fqdn: string,
  record: { type: string; cfRecordId?: string | null }
): Promise<{ ok: boolean; error?: string }> {
  if (record.type === 'REDIRECT' || !record.cfRecordId) {
    return { ok: true };
  }
  const keyId = credential.keyId.trim();
  const secret = credential.secret.trim();
  if (!keyId || !secret) {
    if (env.DB) {
      return { ok: false, error: 'AliDNS 凭据缺失，无法撤销上游解析记录' };
    }
    return { ok: true };
  }

  try {
    const res = await callAliDnsApi(keyId, secret, 'DeleteDomainRecord', {
      RecordId: record.cfRecordId.trim(),
    });
    if (!res.ok) {
      const code = res.errorCode || '';
      if (code === 'DomainRecordNotExist' || code.includes('NotExist')) {
        return { ok: true };
      }
      return { ok: false, error: res.errorMessage || 'AliDNS DeleteDomainRecord failed' };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'AliDNS delete request failed' };
  }
}

export async function testAliDnsZone(
  env: CloudflareEnv,
  upstreamZone?: string,
  accessKeyId?: string,
  accessKeySecret?: string
): Promise<{ ok: boolean; zoneName?: string; status?: string; error?: string }> {
  const cleanZone = (upstreamZone || '').trim().toLowerCase().replace(/\.+$/, '');
  const cleanId = (accessKeyId || '').trim();
  const cleanSecret = (accessKeySecret || '').trim();

  if (!cleanZone) {
    return { ok: false, error: '请填写阿里云解析主域名（例如 example.com）。' };
  }
  if (!cleanId || !cleanSecret) {
    if (!env.DB) {
      return { ok: true, zoneName: cleanZone, status: 'active (preview mode)' };
    }
    return { ok: false, error: '请填写阿里云 AccessKeyId 与 AccessKeySecret。' };
  }

  try {
    const res = await callAliDnsApi<{ DomainName?: string; GroupName?: string; InstanceExpired?: boolean }>(
      cleanId,
      cleanSecret,
      'DescribeDomainInfo',
      { DomainName: cleanZone }
    );
    if (!res.ok) {
      return { ok: false, error: res.errorMessage || '阿里云 DNS 连通性校验失败' };
    }
    return {
      ok: true,
      zoneName: res.data?.DomainName || cleanZone,
      status: res.data?.InstanceExpired ? 'expired' : 'active',
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Unable to reach AliDNS API' };
  }
}
