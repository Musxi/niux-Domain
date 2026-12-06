import type { EdgeSyncResult } from '../cloudflare';

const DNSPOD_HOST = 'dnspod.tencentcloudapi.com';
const DNSPOD_SERVICE = 'dnspod';
const DNSPOD_VERSION = '2021-03-23';

export interface DnspodSignInput {
  secretId: string;
  secretKey: string;
  action: string;
  payload: Record<string, unknown> | string;
  timestampSec?: number;
  host?: string;
  service?: string;
  version?: string;
  region?: string;
}

export interface DnspodSignedRequest {
  url: string;
  headers: Record<string, string>;
  body: string;
  timestamp: number;
  date: string;
  credentialScope: string;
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

async function hmacSha256Raw(keyBytes: Uint8Array, message: string): Promise<Uint8Array> {
  const keyBuf = keyBytes.buffer.slice(keyBytes.byteOffset, keyBytes.byteOffset + keyBytes.byteLength) as ArrayBuffer;
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBuf,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode(message));
  return new Uint8Array(sig);
}

/**
 * Pure Web Crypto signer implementing Tencent Cloud API v3 (TC3-HMAC-SHA256).
 */
export async function signDnspodTc3Request(input: DnspodSignInput): Promise<DnspodSignedRequest> {
  const host = input.host?.trim() || DNSPOD_HOST;
  const service = input.service?.trim() || DNSPOD_SERVICE;
  const version = input.version?.trim() || DNSPOD_VERSION;
  const timestamp = input.timestampSec ?? Math.floor(Date.now() / 1000);
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10);
  const body = typeof input.payload === 'string' ? input.payload : JSON.stringify(input.payload);

  const contentType = 'application/json; charset=utf-8';
  const canonicalHeaders =
    `content-type:${contentType}\n` +
    `host:${host}\n` +
    `x-tc-action:${input.action.toLowerCase()}\n`;
  const signedHeaders = 'content-type;host;x-tc-action';
  const hashedRequestPayload = await sha256Hex(body);

  const canonicalRequest = [
    'POST',
    '/',
    '',
    canonicalHeaders,
    signedHeaders,
    hashedRequestPayload,
  ].join('\n');

  const algorithm = 'TC3-HMAC-SHA256';
  const credentialScope = `${date}/${service}/tc3_request`;
  const hashedCanonicalRequest = await sha256Hex(canonicalRequest);
  const stringToSign = [
    algorithm,
    String(timestamp),
    credentialScope,
    hashedCanonicalRequest,
  ].join('\n');

  const encoder = new TextEncoder();
  const secretDate = await hmacSha256Raw(encoder.encode(`TC3${input.secretKey}`), date);
  const secretService = await hmacSha256Raw(secretDate, service);
  const secretSigning = await hmacSha256Raw(secretService, 'tc3_request');
  const signature = bytesToHex(await hmacSha256Raw(secretSigning, stringToSign));

  const authorization = `${algorithm} Credential=${input.secretId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const headers: Record<string, string> = {
    'Content-Type': contentType,
    Host: host,
    'X-TC-Action': input.action,
    'X-TC-Version': version,
    'X-TC-Timestamp': String(timestamp),
    Authorization: authorization,
  };
  if (input.region?.trim()) {
    headers['X-TC-Region'] = input.region.trim();
  }

  return {
    url: `https://${host}/`,
    headers,
    body,
    timestamp,
    date,
    credentialScope,
    canonicalRequest,
    stringToSign,
    signature,
    authorization,
  };
}

function clampDnspodTtl(ttl: number): number {
  const num = Number(ttl);
  if (!Number.isFinite(num) || num <= 1) return 600;
  return Math.max(600, Math.min(604800, Math.round(num)));
}

function extractRelativeSubdomain(fqdn: string, upstreamZone: string): string {
  const cleanFqdn = fqdn.trim().toLowerCase().replace(/\.+$/, '');
  const cleanZone = upstreamZone.trim().toLowerCase().replace(/\.+$/, '');
  if (!cleanZone || cleanFqdn === cleanZone) return '@';
  const suffix = `.${cleanZone}`;
  if (cleanFqdn.endsWith(suffix)) {
    return cleanFqdn.slice(0, cleanFqdn.length - suffix.length) || '@';
  }
  return cleanFqdn;
}

function parseMxRecord(value: string, priority?: number | null): { target: string; mx: number } {
  const parts = value.trim().split(/\s+/);
  if (parts.length === 2 && !Number.isNaN(Number(parts[0]))) {
    return {
      mx: Math.max(1, Math.min(50, Math.round(Number(parts[0])))),
      target: parts[1].replace(/\.+$/, ''),
    };
  }
  const fallbackPriority = priority !== undefined && priority !== null ? Number(priority) : 10;
  return {
    mx: Math.max(1, Math.min(50, Math.round(Number.isFinite(fallbackPriority) ? fallbackPriority : 10))),
    target: value.trim().replace(/\.+$/, ''),
  };
}

async function callDnspodApi<T = Record<string, any>>(
  secretId: string,
  secretKey: string,
  action: string,
  payload: Record<string, unknown>
): Promise<{ ok: boolean; response?: T; errorCode?: string; errorMessage?: string }> {
  const signed = await signDnspodTc3Request({
    secretId,
    secretKey,
    action,
    payload,
  });
  const res = await fetch(signed.url, {
    method: 'POST',
    headers: signed.headers,
    body: signed.body,
    signal: AbortSignal.timeout(10000),
  });
  const data = (await res.json().catch(() => ({}))) as { Response?: T & { Error?: { Code?: string; Message?: string } } };
  const resp = data?.Response;
  if (!res.ok || resp?.Error) {
    return {
      ok: false,
      errorCode: resp?.Error?.Code || `HTTP_${res.status}`,
      errorMessage: resp?.Error?.Message || `DNSPod API HTTP ${res.status}`,
    };
  }
  return { ok: true, response: resp };
}

export async function syncDnspodRecord(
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
      syncNote: 'dnspod_redirect_unsupported',
      error: 'DNSPod 接入后缀不支持边缘 302 REDIRECT 记录，请使用 CNAME / A / AAAA 记录。',
    };
  }

  const upstreamZone = credential.upstreamZone.trim().toLowerCase().replace(/\.+$/, '');
  const keyId = credential.keyId.trim();
  const secret = credential.secret.trim();

  if (!upstreamZone || !keyId || !secret) {
    if (!env.DB) {
      return {
        syncStatus: 'synced',
        cfRecordId: record.cfRecordId || `dp_sim_${Date.now()}`,
        syncNote: 'dnspod_preview_synced',
      };
    }
    return {
      syncStatus: 'pending',
      cfRecordId: record.cfRecordId || null,
      syncNote: 'dnspod_credentials_missing',
      error: 'DNSPod 接入凭据（主域名、SecretId 或 SecretKey）未配置完整。',
    };
  }

  const subDomain = extractRelativeSubdomain(fqdn, upstreamZone);
  const ttl = clampDnspodTtl(record.ttl);
  let value = record.value.trim();
  let mx: number | undefined;
  if (record.type === 'MX') {
    const parsedMx = parseMxRecord(value, record.priority);
    value = parsedMx.target;
    mx = parsedMx.mx;
  }

  const basePayload: Record<string, unknown> = {
    Domain: upstreamZone,
    SubDomain: subDomain,
    RecordType: record.type,
    RecordLine: '默认',
    Value: value,
    TTL: ttl,
  };
  if (mx !== undefined) {
    basePayload.MX = mx;
  }

  try {
    if (record.cfRecordId && /^\d+$/.test(record.cfRecordId.trim())) {
      const modifyRes = await callDnspodApi<{ RecordId?: number }>(keyId, secret, 'ModifyRecord', {
        ...basePayload,
        RecordId: Number(record.cfRecordId.trim()),
      });
      if (modifyRes.ok) {
        return {
          syncStatus: 'synced',
          cfRecordId: String(modifyRes.response?.RecordId ?? record.cfRecordId.trim()),
          syncNote: 'dnspod_updated',
        };
      }
      const errCode = modifyRes.errorCode || '';
      const isMissingRecord = errCode.includes('RecordIdInvalid') || errCode.includes('ResourceNotFound');
      if (!isMissingRecord) {
        return {
          syncStatus: 'failed',
          cfRecordId: record.cfRecordId || null,
          syncNote: 'dnspod_modify_failed',
          error: modifyRes.errorMessage || 'DNSPod ModifyRecord failed',
        };
      }
    }

    const createRes = await callDnspodApi<{ RecordId?: number }>(keyId, secret, 'CreateRecord', basePayload);
    if (!createRes.ok || createRes.response?.RecordId === undefined) {
      throw new Error(createRes.errorMessage || 'DNSPod CreateRecord failed');
    }

    return {
      syncStatus: 'synced',
      cfRecordId: String(createRes.response.RecordId),
      syncNote: 'dnspod_created',
    };
  } catch (err: any) {
    return {
      syncStatus: 'failed',
      cfRecordId: record.cfRecordId || null,
      syncNote: 'dnspod_failed',
      error: err?.message || 'DNSPod DNS API sync failed',
    };
  }
}

export async function revokeDnspodRecord(
  env: CloudflareEnv,
  credential: { upstreamZone: string; keyId: string; secret: string },
  _fqdn: string,
  record: { type: string; cfRecordId?: string | null }
): Promise<{ ok: boolean; error?: string }> {
  if (record.type === 'REDIRECT' || !record.cfRecordId) {
    return { ok: true };
  }
  const upstreamZone = credential.upstreamZone.trim().toLowerCase().replace(/\.+$/, '');
  const keyId = credential.keyId.trim();
  const secret = credential.secret.trim();
  if (!upstreamZone || !keyId || !secret) {
    if (env.DB) {
      return { ok: false, error: 'DNSPod 凭据缺失，无法撤销上游解析记录' };
    }
    return { ok: true };
  }
  const recordIdNum = Number(record.cfRecordId.trim());
  if (!Number.isInteger(recordIdNum) || recordIdNum <= 0) {
    return { ok: true };
  }

  try {
    const res = await callDnspodApi(keyId, secret, 'DeleteRecord', {
      Domain: upstreamZone,
      RecordId: recordIdNum,
    });
    if (!res.ok) {
      const code = res.errorCode || '';
      if (code.includes('RecordIdInvalid') || code.includes('ResourceNotFound')) {
        return { ok: true };
      }
      return { ok: false, error: res.errorMessage || 'DNSPod DeleteRecord failed' };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'DNSPod delete request failed' };
  }
}

export async function testDnspodZone(
  env: CloudflareEnv,
  upstreamZone?: string,
  secretId?: string,
  secretKey?: string
): Promise<{ ok: boolean; zoneName?: string; status?: string; error?: string }> {
  const cleanZone = (upstreamZone || '').trim().toLowerCase().replace(/\.+$/, '');
  const cleanId = (secretId || '').trim();
  const cleanSecret = (secretKey || '').trim();

  if (!cleanZone) {
    return { ok: false, error: '请填写 DNSPod 主域名（例如 example.com）。' };
  }
  if (!cleanId || !cleanSecret) {
    if (!env.DB) {
      return { ok: true, zoneName: cleanZone, status: 'active (preview mode)' };
    }
    return { ok: false, error: '请填写腾讯云 SecretId 与 SecretKey。' };
  }

  try {
    const res = await callDnspodApi<{ DomainInfo?: { Domain?: string; Status?: string } }>(
      cleanId,
      cleanSecret,
      'DescribeDomain',
      { Domain: cleanZone }
    );
    if (!res.ok) {
      return { ok: false, error: res.errorMessage || 'DNSPod 连通性校验失败' };
    }
    return {
      ok: true,
      zoneName: res.response?.DomainInfo?.Domain || cleanZone,
      status: res.response?.DomainInfo?.Status || 'ENABLE',
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Unable to reach DNSPod API' };
  }
}
