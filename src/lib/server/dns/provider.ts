import type { DnsProviderType } from '../../../types';
import {
  revokeRecordFromEdge,
  syncRecordToEdge,
  testCloudflareZone,
  type EdgeSyncResult,
} from '../cloudflare';
import { decryptSecret } from '../crypto';
import { revokeAliDnsRecord, syncAliDnsRecord, testAliDnsZone } from './alidns';
import { revokeDnspodRecord, syncDnspodRecord, testDnspodZone } from './dnspod';

export interface ZoneDnsCredentialResolved {
  domainId: string;
  provider: DnsProviderType;
  upstreamZone: string;
  keyId: string;
  secret: string;
  keyHint: string;
  decryptError?: string;
}

export interface DnsProviderZoneRef {
  id?: string;
  dnsProvider?: DnsProviderType;
  cfZoneId?: string;
  fullAddress?: string;
}

export interface DnsProviderSyncRecordInput {
  type: string;
  value: string;
  ttl: number;
  proxied: boolean;
  priority?: number | null;
  cfRecordId?: string | null;
}

export interface DnsProviderVerifyResult {
  ok: boolean;
  provider: DnsProviderType;
  zoneName?: string;
  status?: string;
  error?: string;
}

export function normalizeDnsProvider(raw?: string | null): DnsProviderType {
  if (raw === 'dnspod' || raw === 'alidns') return raw;
  return 'cloudflare';
}

export async function resolveZoneDnsCredential(
  env: CloudflareEnv,
  domainId?: string,
  fallbackZone?: DnsProviderZoneRef
): Promise<ZoneDnsCredentialResolved> {
  const defaultProvider = normalizeDnsProvider(fallbackZone?.dnsProvider);
  const fallback: ZoneDnsCredentialResolved = {
    domainId: domainId || fallbackZone?.id || '',
    provider: defaultProvider,
    upstreamZone: fallbackZone?.cfZoneId?.trim() || '',
    keyId: '',
    secret: '',
    keyHint: '',
  };

  if (!env.DB || !fallback.domainId) {
    return fallback;
  }

  try {
    const row = await env.DB.prepare(
      `SELECT domain_id, provider, upstream_zone, key_id_enc, secret_enc, key_hint
       FROM zone_dns_credentials
       WHERE domain_id = ?`
    )
      .bind(fallback.domainId)
      .first<{
        domain_id: string;
        provider: string;
        upstream_zone: string;
        key_id_enc: string;
        secret_enc: string;
        key_hint: string;
      }>();

    if (!row) {
      return fallback;
    }

    const resolvedBase: ZoneDnsCredentialResolved = {
      domainId: row.domain_id,
      provider: normalizeDnsProvider(row.provider),
      upstreamZone: row.upstream_zone?.trim() || fallback.upstreamZone,
      keyId: '',
      secret: '',
      keyHint: row.key_hint || '',
    };

    try {
      const keyId = row.key_id_enc ? await decryptSecret(row.key_id_enc, env) : '';
      const secret = row.secret_enc ? await decryptSecret(row.secret_enc, env) : '';

      return {
        ...resolvedBase,
        keyId,
        secret,
      };
    } catch (decryptErr) {
      console.warn(
        `[DNS Provider] Failed to decrypt stored credentials for domain ${row.domain_id}:`,
        decryptErr
      );
      return {
        ...resolvedBase,
        decryptError: 'DNS 凭据解密失败，请检查 ENCRYPTION_MASTER_KEY 或在后台重新保存密钥',
      };
    }
  } catch (err) {
    console.error('Failed to resolve zone DNS credential:', err);
    return fallback;
  }
}

export async function syncRecordViaProvider(
  env: CloudflareEnv,
  zone: DnsProviderZoneRef,
  fqdn: string,
  record: DnsProviderSyncRecordInput,
  credentialOverride?: Partial<ZoneDnsCredentialResolved>
): Promise<EdgeSyncResult> {
  const stored: ZoneDnsCredentialResolved =
    credentialOverride?.provider &&
    (credentialOverride.secret !== undefined ||
      credentialOverride.upstreamZone !== undefined ||
      credentialOverride.decryptError !== undefined)
      ? {
          domainId: zone.id || '',
          provider: normalizeDnsProvider(credentialOverride.provider),
          upstreamZone: credentialOverride.upstreamZone ?? zone.cfZoneId ?? '',
          keyId: credentialOverride.keyId ?? '',
          secret: credentialOverride.secret ?? '',
          keyHint: credentialOverride.keyHint ?? '',
          decryptError: credentialOverride.decryptError,
        }
      : await resolveZoneDnsCredential(env, zone.id, zone);

  const decryptErr = stored.decryptError || credentialOverride?.decryptError;
  if (decryptErr && !credentialOverride?.secret?.trim()) {
    return {
      syncStatus: 'failed',
      cfRecordId: record.cfRecordId || null,
      syncNote: 'credential_decrypt_failed',
      error: decryptErr,
    };
  }

  const provider = normalizeDnsProvider(credentialOverride?.provider ?? zone.dnsProvider ?? stored.provider);
  const upstreamZone = credentialOverride?.upstreamZone?.trim() || stored.upstreamZone || zone.cfZoneId?.trim() || '';
  const keyId = credentialOverride?.keyId ?? stored.keyId;
  const secret = credentialOverride?.secret ?? stored.secret;

  if (provider === 'dnspod') {
    return syncDnspodRecord(
      env,
      { upstreamZone, keyId, secret },
      fqdn,
      {
        ...record,
        proxied: false,
        ttl: Math.max(600, Number(record.ttl) || 600),
      }
    );
  }

  if (provider === 'alidns') {
    return syncAliDnsRecord(
      env,
      { upstreamZone, keyId, secret },
      fqdn,
      {
        ...record,
        proxied: false,
        ttl: Math.max(600, Number(record.ttl) || 600),
      }
    );
  }

  return syncRecordToEdge(
    env,
    upstreamZone || undefined,
    fqdn,
    record,
    secret || undefined
  );
}

export async function revokeRecordViaProvider(
  env: CloudflareEnv,
  zone: DnsProviderZoneRef,
  fqdn: string,
  record: { type: string; cfRecordId?: string | null },
  credentialOverride?: Partial<ZoneDnsCredentialResolved>
): Promise<{ ok: boolean; error?: string }> {
  const stored: ZoneDnsCredentialResolved =
    credentialOverride?.provider &&
    (credentialOverride.secret !== undefined ||
      credentialOverride.upstreamZone !== undefined ||
      credentialOverride.decryptError !== undefined)
      ? {
          domainId: zone.id || '',
          provider: normalizeDnsProvider(credentialOverride.provider),
          upstreamZone: credentialOverride.upstreamZone ?? zone.cfZoneId ?? '',
          keyId: credentialOverride.keyId ?? '',
          secret: credentialOverride.secret ?? '',
          keyHint: credentialOverride.keyHint ?? '',
          decryptError: credentialOverride.decryptError,
        }
      : await resolveZoneDnsCredential(env, zone.id, zone);
  const decryptErr = stored.decryptError || credentialOverride?.decryptError;
  if (decryptErr && !credentialOverride?.secret?.trim()) {
    return { ok: false, error: decryptErr };
  }
  const provider = normalizeDnsProvider(credentialOverride?.provider ?? zone.dnsProvider ?? stored.provider);
  const upstreamZone = credentialOverride?.upstreamZone?.trim() || stored.upstreamZone || zone.cfZoneId?.trim() || '';
  const keyId = credentialOverride?.keyId ?? stored.keyId;
  const secret = credentialOverride?.secret ?? stored.secret;

  if (provider === 'dnspod') {
    return revokeDnspodRecord(env, { upstreamZone, keyId, secret }, fqdn, record);
  }

  if (provider === 'alidns') {
    return revokeAliDnsRecord(env, { upstreamZone, keyId, secret }, fqdn, record);
  }

  return revokeRecordFromEdge(env, upstreamZone || undefined, fqdn, record, secret || undefined);
}

export async function verifyZoneViaProvider(
  env: CloudflareEnv,
  params: {
    provider?: DnsProviderType | string;
    domainId?: string;
    upstreamZone?: string;
    keyId?: string;
    secret?: string;
  }
): Promise<DnsProviderVerifyResult> {
  const stored = params.domainId
    ? await resolveZoneDnsCredential(env, params.domainId, { dnsProvider: normalizeDnsProvider(params.provider) })
    : null;
  const provider = normalizeDnsProvider(params.provider ?? stored?.provider);
  if (stored?.decryptError && !params.secret?.trim()) {
    return { ok: false, provider, error: stored.decryptError };
  }
  const upstreamZone = params.upstreamZone?.trim() || stored?.upstreamZone || '';
  const keyId = params.keyId?.trim() || stored?.keyId || '';
  const secret = params.secret?.trim() || stored?.secret || '';

  if (provider === 'dnspod') {
    const res = await testDnspodZone(env, upstreamZone, keyId, secret);
    return { ...res, provider };
  }

  if (provider === 'alidns') {
    const res = await testAliDnsZone(env, upstreamZone, keyId, secret);
    return { ...res, provider };
  }

  const res = await testCloudflareZone(env, upstreamZone || undefined, secret || undefined);
  return { ...res, provider: 'cloudflare' };
}
