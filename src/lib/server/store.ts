import type {
  AbuseReasonCategory,
  AbuseReport,
  AbuseReportStatus,
  ApprovalPolicy,
  AuditLogEntry,
  CommunityPost,
  DnsProviderType,
  DnsRecord,
  DomainExpiryMode,
  DomainInquiry,
  DomainListing,
  DomainOrder,
  DomainRegistrationData,
  DomainSafetyScan,
  GeoActionKey,
  GeoAuditSnapshot,
  GeoCitationCheckRecord,
  GeoCitationCompetitorItem,
  GeoCitationPromptType,
  GeoCitationUrlItem,
  GeoCreditLedgerEntry,
  GeoHostedAsset,
  GeoProject,
  GeoPushLog,
  GlobalDnsRecord,
  InquiryStatus,
  Language,
  MarketStats,
  RecordType,
  SafetyActionTaken,
  SafetyVerdict,
  ShowcaseItem,
  ShowcaseStatus,
  SystemConfig,
  User,
  UserApiKeyRecord,
  UserGeoWallet,
  UserPlan,
  ZoneDnsCredentialPublic,
} from '../../types';
import {
  BASE_STATS,
  DEFAULT_CONFIG,
  DEFAULT_SECURITY_CONFIG,
  DEFAULT_ZONES,
  mergeSystemConfig,
  resolveEffectiveApprovalPolicy,
  SEED_AUDIT_LOGS,
  SEED_DNS_RECORDS,
  SEED_DOMAINS,
  SEED_GEO_AUDITS,
  SEED_GEO_CREDIT_LEDGER,
  SEED_GEO_HOSTED_ASSETS,
  SEED_GEO_PUSH_LOGS,
  SEED_INQUIRIES,
  SEED_ORDERS,
  SEED_POSTS,
  SEED_REGISTRATIONS,
  SEED_SHOWCASE,
  SEED_USERS,
  splitDomainWithSuffix,
} from '../defaults';
import { normalizeGeoTierId, resolveEffectiveGeoTier } from '../geo/registry';
import { commitGeoBalance, type ClaimSnapshot } from './geoBalance';
import { commitGeoPublish, readPublishReceipt, readPublishTarget, type PublishInput } from './geoPublish';
import { resolveLocalizedPrice } from '../i18n';
import { generateApiKey, hashApiKey, isValidApiKeyFormat, resolveUserByApiKey } from './apiKeys';
import { decryptSecret, encryptSecret } from './crypto';
import {
  normalizeDnsProvider,
  resolveZoneDnsCredential,
  revokeRecordViaProvider,
  syncRecordViaProvider,
  type DnsProviderZoneRef,
  type ZoneDnsCredentialResolved,
} from './dns/provider';
import {
  checkBrandAndAbuseLabel,
  checkCloudflareSafetyDns,
  type SafetyEvaluationResult,
} from './safetyScanner';
import { Validators } from '../../utils/validators';
import { sanitizeSystemConfig, ServerValidators } from './security';

interface StoredZoneCredentialMemory {
  domainId: string;
  provider: DnsProviderType;
  upstreamZone: string;
  keyIdEnc: string;
  secretEnc: string;
  keyHint: string;
  updatedAt: string;
}

interface StoredApiKeyMemory extends UserApiKeyRecord {
  keyHash: string;
}

interface MemoryStoreState {
  config: SystemConfig;
  zones: DomainListing[];
  domains: DomainListing[];
  registrations: DomainRegistrationData[];
  records: DnsRecord[];
  inquiries: DomainInquiry[];
  orders: DomainOrder[];
  showcase: ShowcaseItem[];
  posts: CommunityPost[];
  users: User[];
  auditLogs: AuditLogEntry[];
  geoAudits: GeoAuditSnapshot[];
  geoCitationChecks: GeoCitationCheckRecord[];
  geoHostedAssets: GeoHostedAsset[];
  geoProjects: GeoProject[];
  geoPushLogs: GeoPushLog[];
  geoCreditLedger: GeoCreditLedgerEntry[];
  zoneCredentials: Record<string, StoredZoneCredentialMemory>;
  safetyScans: DomainSafetyScan[];
  abuseReports: AbuseReport[];
  apiKeys: StoredApiKeyMemory[];
  domainLastScannedAt: Record<string, string>;
}

function getMemoryStore(): MemoryStoreState {
  const g = globalThis as unknown as { __NIUX_ASTRO_STORE__?: MemoryStoreState };
  if (!g.__NIUX_ASTRO_STORE__) {
    g.__NIUX_ASTRO_STORE__ = {
      config: structuredClone(DEFAULT_CONFIG),
      zones: structuredClone(DEFAULT_ZONES),
      domains: structuredClone(SEED_DOMAINS),
      registrations: structuredClone(SEED_REGISTRATIONS),
      records: structuredClone(SEED_DNS_RECORDS),
      inquiries: structuredClone(SEED_INQUIRIES),
      orders: structuredClone(SEED_ORDERS),
      showcase: structuredClone(SEED_SHOWCASE),
      posts: structuredClone(SEED_POSTS),
      users: structuredClone(SEED_USERS),
      auditLogs: structuredClone(SEED_AUDIT_LOGS),
      geoAudits: structuredClone(SEED_GEO_AUDITS),
      geoCitationChecks: [],
      geoHostedAssets: structuredClone(SEED_GEO_HOSTED_ASSETS),
      geoProjects: [],
      geoPushLogs: structuredClone(SEED_GEO_PUSH_LOGS),
      geoCreditLedger: structuredClone(SEED_GEO_CREDIT_LEDGER),
      zoneCredentials: {},
      safetyScans: [],
      abuseReports: [],
      apiKeys: [],
      domainLastScannedAt: {},
    };
  } else {
    if (!g.__NIUX_ASTRO_STORE__.zoneCredentials) g.__NIUX_ASTRO_STORE__.zoneCredentials = {};
    if (!Array.isArray(g.__NIUX_ASTRO_STORE__.safetyScans)) g.__NIUX_ASTRO_STORE__.safetyScans = [];
    if (!Array.isArray(g.__NIUX_ASTRO_STORE__.abuseReports)) g.__NIUX_ASTRO_STORE__.abuseReports = [];
    if (!Array.isArray(g.__NIUX_ASTRO_STORE__.apiKeys)) g.__NIUX_ASTRO_STORE__.apiKeys = [];
    if (!Array.isArray(g.__NIUX_ASTRO_STORE__.geoCitationChecks)) g.__NIUX_ASTRO_STORE__.geoCitationChecks = [];
    if (!g.__NIUX_ASTRO_STORE__.domainLastScannedAt) g.__NIUX_ASTRO_STORE__.domainLastScannedAt = {};
  }
  return g.__NIUX_ASTRO_STORE__;
}

/**
 * Escapes `%`, `_`, and `\` and caps raw input length at 40 chars for safe D1 LIKE queries (`ESCAPE '\'`).
 */
export function safeD1LikePattern(raw: string): string {
  const truncated = (raw || '').trim().slice(0, 40);
  const escaped = truncated.replace(/[\\%_]/g, (ch) => `\\${ch}`);
  return `%${escaped}%`;
}

const LAST_ACTIVE_DEDUPE_MS = 24 * 60 * 60 * 1000;
const MAX_LAST_ACTIVE_CACHE = 2000;
const storeLastActiveCache = new Map<string, number>();

export function resetLastActiveMemo(): void {
  storeLastActiveCache.clear();
}

function mapDomainRow(r: any): DomainListing {
  return {
    id: r.id,
    name: r.name || '',
    tld: r.tld || '',
    rootDomain: r.root_domain || undefined,
    zonePrefix: r.zone_prefix || '',
    fullAddress: r.full_address,
    description: r.description || '',
    salePrice: Number(r.sale_price ?? r.price ?? 0),
    price: Number(r.price ?? r.sale_price ?? 0),
    currency: r.currency === 'ETH' ? 'ETH' : 'USD',
    category: r.category || 'other',
    gradientClass: r.gradient_class || 'from-blue-500 to-cyan-500',
    letter: r.letter || (r.full_address || 'N')[0].toUpperCase(),
    isPremium: Boolean(r.is_premium),
    status: r.status || 'available',
    listingType: r.listing_type === 'negotiate' ? 'negotiate' : 'buy_now',
    dnsStatus: r.dns_status || 'verified',
    isMarketplaceListed: Boolean(r.is_marketplace_listed),
    allowRegistration: Boolean(r.allow_registration),
    registrationQuota: Number(r.registration_quota ?? 0),
    cfZoneId: r.cf_zone_id || '',
    dnsProvider: normalizeDnsProvider(r.dns_provider),
    approvalPolicy: (r.approval_policy === 'auto' || r.approval_policy === 'manual'
      ? r.approval_policy
      : 'inherit') as ApprovalPolicy,
    ownerId: r.owner_id || undefined,
    registeredDate: r.registered_date || undefined,
    expiryDate: r.expiry_date || undefined,
  };
}

function extractTargetForDoh(recordType: RecordType, value: string): string | null {
  const clean = (value || '').trim();
  if (!clean) return null;
  if (recordType === 'REDIRECT' || recordType === 'CNAME' || recordType === 'A' || recordType === 'AAAA') {
    return clean;
  }
  if (recordType === 'MX') {
    const parts = clean.split(/\s+/);
    return parts.length === 2 ? parts[1] : clean;
  }
  return null;
}

function isAcmeChallengeTxt(host: string, recordType: RecordType): boolean {
  const cleanHost = (host || '@').trim().toLowerCase();
  return recordType === 'TXT' && (cleanHost === '_acme-challenge' || cleanHost.startsWith('_acme-challenge.'));
}

function deactivateHostedAssetStatement(db: D1Database, domain: string) {
  return db.prepare(
    'UPDATE geo_hosted_assets SET is_active = 0, updated_at = ? WHERE domain = ? AND is_active != 0'
  ).bind(new Date().toISOString(), domain.trim().toLowerCase());
}

export class GeoHostingLimitError extends Error {
  readonly code = 'TIER_LIMIT_REACHED';

  constructor() {
    // The publish handler forwards the message when refunding a failed save.
    super('TIER_LIMIT_REACHED: 托管名额已满，请刷新后重试。');
  }
}

// The API checks permanent-point eligibility before charging edgePublish.
// The charge can consume those last points; enforce the unlocked cap here.
function hostingSlotCap(limit: number): number {
  return limit === 0 ? 1 : limit;
}

function geoBucket(monthly: number, permanent: number): GeoCreditLedgerEntry['bucket'] {
  return permanent ? (monthly ? 'mixed' : 'permanent') : 'monthly';
}

async function commitGeoCredits(
  db: D1Database,
  entry: Pick<GeoCreditLedgerEntry, 'userId' | 'action' | 'domain' | 'detail'>,
  monthlyDelta: number,
  permanentDelta: number,
  expected?: { monthly: number; permanent: number }
) {
  const id = `geo_led_${crypto.randomUUID()}`;
  const delta = monthlyDelta + permanentDelta;
  const bucket = geoBucket(monthlyDelta, permanentDelta);
  const createdAt = new Date().toISOString();
  // Test the spend CAS inside the transaction. A stale attempt inserts nothing,
  // so it cannot move the balance or leave a ledger entry behind.
  const insert = db.prepare(
    `INSERT INTO geo_credit_ledger (id, user_id, action, delta, balance_after, bucket, domain, detail, created_at)
     SELECT ?, id, ?, ?, MAX(0, geo_credits) + MAX(0, geo_permanent_credits) + ?, ?, ?, ?, ?
     FROM users WHERE id = ?${expected ? ' AND geo_credits = ? AND geo_permanent_credits = ?' : ''}`
  ).bind(id, entry.action, delta, delta, bucket, entry.domain || '', entry.detail, createdAt, entry.userId,
    ...(expected ? [expected.monthly, expected.permanent] : []));
  const results = await db.batch<{ geo_credits: number; geo_permanent_credits: number }>([
    insert,
    db.prepare(
      `UPDATE users SET geo_credits = MAX(0, geo_credits) + ?,
         geo_permanent_credits = MAX(0, geo_permanent_credits) + ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND changes() = 1
       RETURNING geo_credits, geo_permanent_credits`
    ).bind(monthlyDelta, permanentDelta, entry.userId),
    // SQLite can skip a write without an error (RAISE(IGNORE)). In that case
    // remove this batch's provisional entry before D1 commits.
    db.prepare('DELETE FROM geo_credit_ledger WHERE id = ? AND changes() = 0').bind(id),
  ]);
  const [ledger, balance, cleanup] = results;
  if (results.length !== 3 || !ledger?.success || !balance?.success || !cleanup?.success) {
    throw new Error('D1 GEO credit transaction failed');
  }
  if (expected && ledger.meta.changes === 0 && balance.meta.changes === 0 && cleanup.meta.changes === 0) {
    return null;
  }
  const row = balance.results[0];
  if (ledger.meta.changes !== 1 || balance.meta.changes !== 1 || cleanup.meta.changes !== 0 ||
      !row || !Number.isFinite(row.geo_credits) || !Number.isFinite(row.geo_permanent_credits)) {
    throw new Error('D1 GEO balance and ledger writes were not confirmed');
  }
  const ledgerEntry: GeoCreditLedgerEntry = {
    ...entry, id, delta, bucket, createdAt, balanceAfter: row.geo_credits + row.geo_permanent_credits,
  };
  return { ledgerEntry, geoCredits: row.geo_credits, geoPermanentCredits: row.geo_permanent_credits };
}

let configMemo: { value: SystemConfig; at: number } | null = null;
const CONFIG_MEMO_TTL_MS = 30_000;

export function resetConfigMemo(): void {
  configMemo = null;
}

export const ServerStore = {
  // --- Audit ---
  async logAudit(
    env: CloudflareEnv,
    action: string,
    operator: string,
    status: AuditLogEntry['status'],
    details: string
  ): Promise<void> {
    const id = `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const timestamp = new Date().toISOString();
    if (env.DB) {
      try {
        await env.DB.prepare(
          'INSERT INTO audit_logs (id, action, operator, status, details) VALUES (?, ?, ?, ?, ?)'
        )
          .bind(id, action, operator, status, details)
          .run();
        return;
      } catch (e) {
        console.warn('D1 logAudit warning:', e);
      }
    }
    const mem = getMemoryStore();
    mem.auditLogs.unshift({ id, timestamp, action, operator, status, details });
    if (mem.auditLogs.length > 200) mem.auditLogs.length = 200;
  },

  async getAuditLogs(env: CloudflareEnv, limit = 100): Promise<AuditLogEntry[]> {
    if (env.DB) {
      try {
        const res = await env.DB.prepare(
          'SELECT id, created_at AS timestamp, action, operator, status, details FROM audit_logs ORDER BY created_at DESC LIMIT ?'
        )
          .bind(limit)
          .all<any>();
        return (res.results || []).map((r) => ({
          id: r.id,
          timestamp: r.timestamp,
          action: r.action,
          operator: r.operator,
          status: r.status || 'info',
          details: r.details || '',
        }));
      } catch {
        return [];
      }
    }
    return getMemoryStore().auditLogs.slice(0, limit);
  },

  // --- System Config ---
  async getConfig(env: CloudflareEnv, options: { fresh?: boolean } = {}): Promise<SystemConfig> {
    if (env.DB) {
      const now = Date.now();
      if (!options.fresh && configMemo && now - configMemo.at < CONFIG_MEMO_TTL_MS) {
        return structuredClone(configMemo.value);
      }
      try {
        const row = await env.DB.prepare("SELECT value FROM system_settings WHERE key = 'config'").first<{
          value: string;
        }>();
        const resolved = row?.value
          ? mergeSystemConfig({ ...JSON.parse(row.value), dataProvider: 'd1' })
          : mergeSystemConfig({ dataProvider: 'd1' });
        configMemo = { value: structuredClone(resolved), at: now };
        return resolved;
      } catch {
        return mergeSystemConfig({ dataProvider: 'd1' });
      }
    }
    return getMemoryStore().config;
  },

  async previewLifecycleModeSwitch(
    env: CloudflareEnv,
    targetMode: DomainExpiryMode
  ): Promise<{ affectedCount: number }> {
    if (targetMode !== 'manual_renew' && targetMode !== 'auto_active') {
      return { affectedCount: 0 };
    }
    const nowIso = new Date().toISOString();
    if (env.DB) {
      try {
        const row = await env.DB.prepare(
          `SELECT COUNT(*) AS cnt FROM registrations
           WHERE is_paid = 0 AND status IN ('active', 'expired') AND expires_at <= ?`
        )
          .bind(nowIso)
          .first<{ cnt: number }>();
        return { affectedCount: Number(row?.cnt || 0) };
      } catch {
        return { affectedCount: 0 };
      }
    }
    const nowMs = Date.now();
    const affectedCount = getMemoryStore().registrations.filter(
      (r) =>
        !r.isPaid &&
        (r.status === 'active' || r.status === 'expired') &&
        Number.isFinite(Date.parse(r.expiresAt)) &&
        Date.parse(r.expiresAt) <= nowMs
    ).length;
    return { affectedCount };
  },

  async saveConfigWithMeta(
    env: CloudflareEnv,
    incoming: any,
    operator = 'admin'
  ): Promise<{ config: SystemConfig; switchedLifecycleAffectedCount?: number }> {
    const clean = sanitizeSystemConfig(incoming);
    const current = await this.getConfig(env, { fresh: true });

    const nextPlans = clean.plans
      ? {
          free: { ...current.plans.free, ...(clean.plans.free || {}) },
          pro: { ...current.plans.pro, ...(clean.plans.pro || {}) },
          enterprise: { ...current.plans.enterprise, ...(clean.plans.enterprise || {}) },
        }
      : current.plans;

    const nextSecurity = clean.security
      ? {
          ...current.security,
          ...clean.security,
          captcha: { ...current.security.captcha, ...(clean.security.captcha || {}) },
          lifecycle: {
            ...(current.security.lifecycle || DEFAULT_SECURITY_CONFIG.lifecycle!),
            ...(clean.security.lifecycle || {}),
          },
          contentSafety: {
            ...(current.security.contentSafety || DEFAULT_SECURITY_CONFIG.contentSafety!),
            ...(clean.security.contentSafety || {}),
          },
          globalApiDailyWriteBudget:
            clean.security.globalApiDailyWriteBudget ??
            current.security.globalApiDailyWriteBudget ??
            DEFAULT_SECURITY_CONFIG.globalApiDailyWriteBudget,
        }
      : current.security;

    const merged = mergeSystemConfig({
      ...current,
      ...clean,
      plans: nextPlans,
      security: nextSecurity,
    });

    const prevMode = current.security.lifecycle?.expiryMode || 'manual_renew';
    const nextMode = merged.security.lifecycle?.expiryMode || 'manual_renew';
    let switchedLifecycleAffectedCount: number | undefined;

    if (
      prevMode === 'never_expire' &&
      (nextMode === 'manual_renew' || nextMode === 'auto_active')
    ) {
      const graceDays = Math.max(0, merged.security.lifecycle?.graceDays ?? 14);
      const nowIso = new Date().toISOString();
      const graceUntilIso = new Date(Date.now() + graceDays * 86_400_000).toISOString();

      if (env.DB) {
        try {
          const res = await env.DB.prepare(
            `UPDATE registrations
             SET grace_until = ?
             WHERE is_paid = 0
               AND status IN ('active', 'expired')
               AND expires_at <= ?
               AND (grace_until IS NULL OR grace_until < ?)`
          )
            .bind(graceUntilIso, nowIso, graceUntilIso)
            .run();
          switchedLifecycleAffectedCount = Number(res.meta?.changes || 0);
        } catch (err) {
          console.warn('D1 lifecycle switch grace_until update warning:', err);
          switchedLifecycleAffectedCount = 0;
        }
      } else {
        const nowMs = Date.now();
        let count = 0;
        for (const r of getMemoryStore().registrations) {
          if (
            !r.isPaid &&
            (r.status === 'active' || r.status === 'expired') &&
            Number.isFinite(Date.parse(r.expiresAt)) &&
            Date.parse(r.expiresAt) <= nowMs
          ) {
            if (!r.graceUntil || Date.parse(r.graceUntil) < Date.parse(graceUntilIso)) {
              r.graceUntil = graceUntilIso;
            }
            count += 1;
          }
        }
        switchedLifecycleAffectedCount = count;
      }
    }

    if (env.DB) {
      await env.DB.prepare(
        "INSERT INTO system_settings (key, value, updated_at) VALUES ('config', ?, CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP"
      )
        .bind(JSON.stringify(merged))
        .run();
    } else {
      getMemoryStore().config = merged;
    }
    configMemo = null;

    await this.logAudit(
      env,
      'Update System Config',
      operator,
      'info',
      switchedLifecycleAffectedCount !== undefined
        ? `Updated CMS / Plans / Security configuration (lifecycle switch protected ${switchedLifecycleAffectedCount} expired free domain(s))`
        : 'Updated CMS / Plans / Security configuration'
    );
    return { config: merged, switchedLifecycleAffectedCount };
  },

  async saveConfig(env: CloudflareEnv, incoming: any, operator = 'admin'): Promise<SystemConfig> {
    const res = await this.saveConfigWithMeta(env, incoming, operator);
    return res.config;
  },

  // --- Zones & Isolated Multi-DNS Credentials ---
  async getZones(env: CloudflareEnv): Promise<DomainListing[]> {
    // Strictly query `domains` only — NEVER JOIN or return `zone_dns_credentials`.
    if (env.DB) {
      try {
        const res = await env.DB.prepare(
          'SELECT * FROM domains WHERE allow_registration = 1 OR (is_marketplace_listed = 0 AND owner_id IS NULL) ORDER BY full_address ASC'
        ).all<any>();
        if (res.results && res.results.length > 0) {
          return res.results.map(mapDomainRow);
        }
      } catch {
        // fallback below
      }
    }
    return getMemoryStore().zones.map((z) => ({
      ...z,
      dnsProvider: normalizeDnsProvider(z.dnsProvider),
    }));
  },

  async upsertZone(env: CloudflareEnv, zone: Partial<DomainListing>, operator = 'admin'): Promise<DomainListing> {
    const fullAddress = (zone.fullAddress || '').trim().toLowerCase().replace(/^\.+|\.+$/g, '');
    if (!fullAddress || !fullAddress.includes('.')) {
      throw new Error('请输入有效的根域或区域后缀（如 niux.com 或 dev.niux.com）');
    }
    const parts = fullAddress.split('.');
    const id = zone.id || `zone_${fullAddress.replace(/[^a-z0-9]/g, '_')}`;
    const nextProvider = normalizeDnsProvider(zone.dnsProvider);

    const existingZones = await this.getZones(env);
    const existingZone = existingZones.find(
      (z) => z.id === id || z.fullAddress.toLowerCase() === fullAddress
    );

    if (existingZone && normalizeDnsProvider(existingZone.dnsProvider) !== nextProvider) {
      const regs = await this.getRegistrations(env);
      const hasBoundRegistrations = regs.some((r) => {
        if (r.status !== 'active' && r.status !== 'pending_verification' && r.status !== 'expired') {
          return false;
        }
        const matched = resolveEffectiveApprovalPolicy(r.domainName, undefined, existingZones).matchedZone;
        return matched?.id === existingZone.id;
      });
      if (hasBoundRegistrations) {
        throw new Error(
          `后缀 ${existingZone.fullAddress} 存在活跃、待审或宽限期注册域名，禁止直接切换 DNS 服务商（防止产生孤儿解析记录）。`
        );
      }
    }

    const item: DomainListing = {
      id,
      name: parts[0],
      tld: `.${parts.slice(1).join('.')}`,
      rootDomain: zone.rootDomain || parts.slice(-2).join('.'),
      zonePrefix: zone.zonePrefix ?? (parts.length > 2 ? parts.slice(0, -2).join('.') : ''),
      fullAddress,
      description: zone.description || `${fullAddress} 官方开放子域名区域`,
      salePrice: Number(zone.salePrice || 0),
      price: Number(zone.salePrice || 0),
      currency: zone.currency === 'ETH' ? 'ETH' : 'USD',
      category: zone.category || 'dev',
      gradientClass: zone.gradientClass || 'from-blue-500 to-cyan-500',
      letter: (zone.letter || parts[0][0] || 'N').toUpperCase(),
      isPremium: Boolean(zone.isPremium),
      status: zone.status || 'available',
      listingType: zone.listingType === 'negotiate' ? 'negotiate' : 'buy_now',
      dnsStatus: zone.dnsStatus || 'verified',
      isMarketplaceListed: Boolean(zone.isMarketplaceListed),
      allowRegistration: zone.allowRegistration !== false,
      registrationQuota: Number(zone.registrationQuota ?? 1000),
      cfZoneId: (zone.cfZoneId || '').trim(),
      dnsProvider: nextProvider,
      approvalPolicy:
        zone.approvalPolicy === 'auto' || zone.approvalPolicy === 'manual'
          ? zone.approvalPolicy
          : 'inherit',
    };

    if (env.DB) {
      await env.DB.prepare(
        `INSERT INTO domains (
          id, name, tld, full_address, root_domain, zone_prefix, description,
          price, sale_price, currency, category, gradient_class, letter,
          is_premium, status, listing_type, dns_status, is_marketplace_listed,
          allow_registration, registration_quota, cf_zone_id, dns_provider, approval_policy
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          full_address = excluded.full_address,
          description = excluded.description,
          sale_price = excluded.sale_price,
          price = excluded.price,
          category = excluded.category,
          is_premium = excluded.is_premium,
          is_marketplace_listed = excluded.is_marketplace_listed,
          allow_registration = excluded.allow_registration,
          registration_quota = excluded.registration_quota,
          cf_zone_id = excluded.cf_zone_id,
          dns_provider = excluded.dns_provider,
          approval_policy = excluded.approval_policy`
      )
        .bind(
          item.id,
          item.name,
          item.tld,
          item.fullAddress,
          item.rootDomain,
          item.zonePrefix,
          item.description,
          item.salePrice,
          item.salePrice,
          item.currency,
          item.category,
          item.gradientClass,
          item.letter,
          item.isPremium ? 1 : 0,
          item.status,
          item.listingType,
          item.dnsStatus,
          item.isMarketplaceListed ? 1 : 0,
          item.allowRegistration ? 1 : 0,
          item.registrationQuota,
          item.cfZoneId || null,
          item.dnsProvider,
          item.approvalPolicy
        )
        .run();
    } else {
      const mem = getMemoryStore();
      const idx = mem.zones.findIndex((z) => z.id === item.id || z.fullAddress === item.fullAddress);
      if (idx >= 0) mem.zones[idx] = item;
      else mem.zones.push(item);
    }

    await this.logAudit(
      env,
      'Upsert Zone',
      operator,
      'success',
      `Zone ${item.fullAddress} (provider=${item.dnsProvider}, policy=${item.approvalPolicy}, cfZoneId=${item.cfZoneId || 'default'})`
    );
    return item;
  },

  async getZoneCredentialSummary(env: CloudflareEnv, domainId: string): Promise<ZoneDnsCredentialPublic> {
    const zones = await this.getZones(env);
    const zone = zones.find((z) => z.id === domainId);
    const fallbackProvider = normalizeDnsProvider(zone?.dnsProvider);
    const fallbackUpstream = zone?.cfZoneId || '';

    if (env.DB) {
      try {
        const row = await env.DB.prepare(
          `SELECT domain_id, provider, upstream_zone, key_id_enc, secret_enc, key_hint, updated_at
           FROM zone_dns_credentials WHERE domain_id = ?`
        )
          .bind(domainId)
          .first<{
            domain_id: string;
            provider: string;
            upstream_zone: string;
            key_id_enc: string;
            secret_enc: string;
            key_hint: string;
            updated_at: string;
          }>();
        if (!row) {
          return {
            domainId,
            provider: fallbackProvider,
            upstreamZone: fallbackUpstream,
            hasCredential: false,
            keyHint: '',
          };
        }
        return {
          domainId: row.domain_id,
          provider: normalizeDnsProvider(row.provider),
          upstreamZone: row.upstream_zone || fallbackUpstream,
          hasCredential: Boolean(row.secret_enc || row.key_id_enc),
          keyHint: row.key_hint || '',
          updatedAt: row.updated_at || undefined,
        };
      } catch {
        return {
          domainId,
          provider: fallbackProvider,
          upstreamZone: fallbackUpstream,
          hasCredential: false,
          keyHint: '',
        };
      }
    }

    const memCred = getMemoryStore().zoneCredentials[domainId];
    if (!memCred) {
      return {
        domainId,
        provider: fallbackProvider,
        upstreamZone: fallbackUpstream,
        hasCredential: false,
        keyHint: '',
      };
    }
    return {
      domainId: memCred.domainId,
      provider: memCred.provider,
      upstreamZone: memCred.upstreamZone || fallbackUpstream,
      hasCredential: Boolean(memCred.secretEnc || memCred.keyIdEnc),
      keyHint: memCred.keyHint,
      updatedAt: memCred.updatedAt,
    };
  },

  async saveZoneCredential(
    env: CloudflareEnv,
    input: {
      domainId: string;
      provider?: DnsProviderType | string;
      upstreamZone?: string;
      keyId?: string;
      secret?: string;
    },
    operator = 'admin'
  ): Promise<ZoneDnsCredentialPublic> {
    const domainId = (input.domainId || '').trim();
    if (!domainId) {
      throw new Error('缺少后缀区域 ID（domainId）');
    }

    const zones = await this.getZones(env);
    const zone = zones.find((z) => z.id === domainId);
    const provider = normalizeDnsProvider(input.provider ?? zone?.dnsProvider);
    const upstreamZone = (input.upstreamZone ?? zone?.cfZoneId ?? '').trim();
    const rawKeyId = (input.keyId ?? '').trim();
    const rawSecret = (input.secret ?? '').trim();

    let existingKeyIdEnc = '';
    let existingSecretEnc = '';
    let existingHint = '';

    if (env.DB) {
      const existing = await env.DB.prepare(
        'SELECT key_id_enc, secret_enc, key_hint FROM zone_dns_credentials WHERE domain_id = ?'
      )
        .bind(domainId)
        .first<{ key_id_enc: string; secret_enc: string; key_hint: string }>();
      if (existing) {
        existingKeyIdEnc = existing.key_id_enc || '';
        existingSecretEnc = existing.secret_enc || '';
        existingHint = existing.key_hint || '';
      }
    } else {
      const existing = getMemoryStore().zoneCredentials[domainId];
      if (existing) {
        existingKeyIdEnc = existing.keyIdEnc || '';
        existingSecretEnc = existing.secretEnc || '';
        existingHint = existing.keyHint || '';
      }
    }

    const keyIdEnc = rawKeyId ? await encryptSecret(rawKeyId, env) : existingKeyIdEnc;
    const secretEnc = rawSecret ? await encryptSecret(rawSecret, env) : existingSecretEnc;
    const keyHint = rawSecret
      ? rawSecret.slice(-4)
      : rawKeyId && !existingHint
      ? rawKeyId.slice(-4)
      : existingHint;
    const updatedAt = new Date().toISOString();

    if (env.DB) {
      await env.DB.prepare(
        `INSERT INTO zone_dns_credentials (domain_id, provider, upstream_zone, key_id_enc, secret_enc, key_hint, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(domain_id) DO UPDATE SET
           provider = excluded.provider,
           upstream_zone = excluded.upstream_zone,
           key_id_enc = excluded.key_id_enc,
           secret_enc = excluded.secret_enc,
           key_hint = excluded.key_hint,
           updated_at = CURRENT_TIMESTAMP`
      )
        .bind(domainId, provider, upstreamZone, keyIdEnc, secretEnc, keyHint)
        .run();

      if (upstreamZone) {
        await env.DB.prepare('UPDATE domains SET cf_zone_id = ? WHERE id = ?')
          .bind(upstreamZone, domainId)
          .run()
          .catch(() => {});
      }
    } else {
      const mem = getMemoryStore();
      mem.zoneCredentials[domainId] = {
        domainId,
        provider,
        upstreamZone,
        keyIdEnc,
        secretEnc,
        keyHint,
        updatedAt,
      };
      if (zone && upstreamZone) {
        zone.cfZoneId = upstreamZone;
      }
    }

    await this.logAudit(
      env,
      'Save Zone DNS Credential',
      operator,
      'success',
      `Updated encrypted ${provider} credentials for ${zone?.fullAddress || domainId} (hint=${keyHint || 'none'})`
    );

    return {
      domainId,
      provider,
      upstreamZone,
      hasCredential: Boolean(secretEnc || keyIdEnc),
      keyHint,
      updatedAt,
    };
  },

  async getZoneCredentialSecret(env: CloudflareEnv, domainId: string): Promise<ZoneDnsCredentialResolved> {
    if (env.DB) {
      return resolveZoneDnsCredential(env, domainId);
    }
    const memCred = getMemoryStore().zoneCredentials[domainId];
    const zone = getMemoryStore().zones.find((z) => z.id === domainId);
    if (!memCred) {
      return {
        domainId,
        provider: normalizeDnsProvider(zone?.dnsProvider),
        upstreamZone: zone?.cfZoneId || '',
        keyId: '',
        secret: '',
        keyHint: '',
      };
    }
    const keyId = memCred.keyIdEnc ? await decryptSecret(memCred.keyIdEnc, env) : '';
    const secret = memCred.secretEnc ? await decryptSecret(memCred.secretEnc, env) : '';
    return {
      domainId: memCred.domainId,
      provider: memCred.provider,
      upstreamZone: memCred.upstreamZone || zone?.cfZoneId || '',
      keyId,
      secret,
      keyHint: memCred.keyHint || '',
    };
  },

  async resolveZoneProviderContext(
    env: CloudflareEnv,
    matchedZone?: DomainListing | null,
    fallbackDomain?: DomainListing | null
  ): Promise<{ zone: DnsProviderZoneRef; credential: ZoneDnsCredentialResolved; provider: DnsProviderType }> {
    const targetId = matchedZone?.id || fallbackDomain?.id || '';
    const credential = targetId
      ? await this.getZoneCredentialSecret(env, targetId)
      : {
          domainId: '',
          provider: normalizeDnsProvider(matchedZone?.dnsProvider ?? fallbackDomain?.dnsProvider),
          upstreamZone: matchedZone?.cfZoneId || fallbackDomain?.cfZoneId || '',
          keyId: '',
          secret: '',
          keyHint: '',
        };
    const provider = normalizeDnsProvider(
      matchedZone?.dnsProvider ?? fallbackDomain?.dnsProvider ?? credential.provider
    );
    const upstreamZone =
      credential.upstreamZone || matchedZone?.cfZoneId || fallbackDomain?.cfZoneId || '';
    const zone: DnsProviderZoneRef = {
      id: targetId || undefined,
      dnsProvider: provider,
      cfZoneId: upstreamZone,
      fullAddress: matchedZone?.fullAddress || fallbackDomain?.fullAddress,
    };
    return {
      zone,
      credential: {
        ...credential,
        provider,
        upstreamZone,
      },
      provider,
    };
  },

  async deleteZone(env: CloudflareEnv, id: string, operator = 'admin'): Promise<void> {
    if (env.DB) {
      await env.DB.prepare('DELETE FROM domains WHERE id = ?').bind(id).run();
    } else {
      const mem = getMemoryStore();
      mem.zones = mem.zones.filter((z) => z.id !== id);
    }
    await this.logAudit(env, 'Delete Zone', operator, 'warning', `Deleted zone ${id}`);
  },

  // --- Domains & Availability ---
  async getDomains(
    env: CloudflareEnv,
    opts?: { ownerId?: string; premiumOnly?: boolean; marketplaceOnly?: boolean }
  ): Promise<DomainListing[]> {
    let list: DomainListing[] = [];
    if (env.DB) {
      const res = opts?.ownerId
        ? await env.DB.prepare('SELECT * FROM domains WHERE owner_id = ? ORDER BY created_at DESC')
            .bind(opts.ownerId)
            .all<any>()
        : await env.DB.prepare('SELECT * FROM domains ORDER BY created_at DESC').all<any>();
      list = (res.results || []).map(mapDomainRow);
    } else {
      list = getMemoryStore().domains;
    }

    if (opts?.ownerId) {
      return list.filter((d) => d.ownerId === opts.ownerId);
    }
    if (opts?.premiumOnly) {
      return list.filter((d) => d.isPremium && d.status === 'available' && d.isMarketplaceListed).slice(0, 4);
    }
    if (opts?.marketplaceOnly) {
      return list.filter((d) => d.isMarketplaceListed && !d.allowRegistration);
    }
    return list;
  },

  async getDomainByIdOrAddress(env: CloudflareEnv, idOrAddress: string): Promise<DomainListing | null> {
    const clean = idOrAddress.trim().toLowerCase();
    const all = await this.getDomains(env);
    return all.find((d) => d.id === idOrAddress || d.fullAddress.toLowerCase() === clean) || null;
  },

  async upsertMarketplaceDomain(
    env: CloudflareEnv,
    domain: Partial<DomainListing>,
    operator = 'admin'
  ): Promise<DomainListing> {
    const fullAddress = (domain.fullAddress || '').trim().toLowerCase().replace(/^\.+|\.+$/g, '');
    if (!fullAddress || !fullAddress.includes('.')) {
      throw new Error('请输入有效的域名地址（例如 ai.niux.com）');
    }
    const parts = fullAddress.split('.');
    const id = domain.id || `dom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const price = Number(domain.salePrice ?? domain.price ?? 0);
    const item: DomainListing = {
      id,
      name: parts[0],
      tld: `.${parts.slice(1).join('.')}`,
      rootDomain: domain.rootDomain || parts.slice(-2).join('.'),
      zonePrefix: domain.zonePrefix ?? parts[0],
      fullAddress,
      description: (domain.description || `${fullAddress} 精选短前缀域名`).slice(0, 260),
      salePrice: Number.isFinite(price) && price >= 0 ? price : 0,
      price: Number.isFinite(price) && price >= 0 ? price : 0,
      currency: domain.currency === 'ETH' ? 'ETH' : 'USD',
      category: domain.category || 'dev',
      gradientClass: domain.gradientClass || 'from-blue-500 to-cyan-500',
      letter: (domain.letter || parts[0][0] || 'N').toUpperCase(),
      isPremium: domain.isPremium !== false,
      status: domain.status || 'available',
      listingType: domain.listingType === 'negotiate' ? 'negotiate' : 'buy_now',
      dnsStatus: domain.dnsStatus || 'verified',
      isMarketplaceListed: domain.isMarketplaceListed !== false,
      allowRegistration: false,
      registrationQuota: 0,
      cfZoneId: (domain.cfZoneId || '').trim(),
      ownerId: domain.ownerId,
    };

    if (env.DB) {
      await env.DB.prepare(
        `INSERT INTO domains (
          id, name, tld, full_address, root_domain, zone_prefix, description,
          price, sale_price, currency, category, gradient_class, letter,
          is_premium, status, listing_type, dns_status, is_marketplace_listed,
          allow_registration, registration_quota, cf_zone_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?)
        ON CONFLICT(id) DO UPDATE SET
          full_address = excluded.full_address,
          description = excluded.description,
          price = excluded.price,
          sale_price = excluded.sale_price,
          category = excluded.category,
          is_premium = excluded.is_premium,
          status = excluded.status,
          listing_type = excluded.listing_type,
          is_marketplace_listed = excluded.is_marketplace_listed,
          cf_zone_id = excluded.cf_zone_id`
      )
        .bind(
          item.id, item.name, item.tld, item.fullAddress, item.rootDomain, item.zonePrefix,
          item.description, item.salePrice, item.salePrice, item.currency, item.category,
          item.gradientClass, item.letter, item.isPremium ? 1 : 0, item.status,
          item.listingType, item.dnsStatus, item.isMarketplaceListed ? 1 : 0, item.cfZoneId || null
        )
        .run();
    } else {
      const mem = getMemoryStore();
      const idx = mem.domains.findIndex((d) => d.id === item.id || d.fullAddress.toLowerCase() === item.fullAddress);
      if (idx >= 0) mem.domains[idx] = { ...mem.domains[idx], ...item };
      else mem.domains.unshift(item);
    }

    await this.logAudit(env, 'Upsert Marketplace Domain', operator, 'success', `${item.fullAddress} ($${item.salePrice}, ${item.listingType})`);
    return item;
  },

  async deleteMarketplaceDomain(env: CloudflareEnv, id: string, operator = 'admin'): Promise<void> {
    if (env.DB) {
      await env.DB.prepare('DELETE FROM domains WHERE id = ?').bind(id).run();
    } else {
      const mem = getMemoryStore();
      mem.domains = mem.domains.filter((d) => d.id !== id);
    }
    await this.logAudit(env, 'Delete Marketplace Domain', operator, 'warning', `Deleted domain ${id}`);
  },

  async checkDomainAvailability(env: CloudflareEnv, rawInput: string, preferredSuffix?: string) {
    const [config, zones, domains] = await Promise.all([
      this.getConfig(env),
      this.getZones(env),
      this.getDomains(env),
    ]);

    const activeZones = zones.filter((z) => z.allowRegistration);
    const activeSuffixes = activeZones.map((z) => `.${z.fullAddress.trim().toLowerCase().replace(/^\.+/, '')}`);
    const normalizedPreferred = preferredSuffix
      ? `.${preferredSuffix.trim().toLowerCase().replace(/^\.+/, '')}`
      : '';
    const lowerInput = rawInput.trim().toLowerCase();
    if (!activeSuffixes.length || (normalizedPreferred && !activeSuffixes.includes(normalizedPreferred))) {
      const reason = activeSuffixes.length ? '该域名后缀暂未开放注册' : '当前暂未开放域名注册';
      const fullAddress = normalizedPreferred && lowerInput.endsWith(normalizedPreferred)
        ? lowerInput
        : `${lowerInput.replace(/\.+$/, '')}${normalizedPreferred}`;
      return {
        available: false,
        reason,
        label: normalizedPreferred && lowerInput.endsWith(normalizedPreferred)
          ? lowerInput.slice(0, -normalizedPreferred.length)
          : lowerInput,
        suffix: normalizedPreferred,
        fullAddress,
        approvalPolicy: config.security.registrationApprovalMode === 'manual' ? 'manual' : 'auto',
        zonePolicy: 'inherit',
        zoneDescription: '',
        registrationQuota: 0,
        domain: null,
        alternatives: [],
      };
    }
    const { label, suffix } = splitDomainWithSuffix(rawInput, normalizedPreferred || undefined, activeSuffixes);
    const fullAddress = `${label}${suffix}`;
    const labelCheck = ServerValidators.validateSubdomainLabel(label, config.security.reservedPrefixes);
    const { effectiveMode, zonePolicy, matchedZone } = resolveEffectiveApprovalPolicy(
      fullAddress,
      config,
      zones
    );
    if (!matchedZone || !activeSuffixes.includes(suffix) || !matchedZone.allowRegistration) {
      return {
        available: false,
        reason: '该域名后缀暂未开放注册',
        label,
        suffix,
        fullAddress,
        approvalPolicy: effectiveMode,
        zonePolicy,
        zoneDescription: matchedZone?.description || '',
        registrationQuota: 0,
        domain: null,
        alternatives: [],
      };
    }

    const alternatives = labelCheck.valid
      ? activeZones
          .filter((z) => `.${z.fullAddress}`.toLowerCase() !== suffix.toLowerCase())
          .map((z) => {
            const altSuffix = `.${z.fullAddress}`;
            const altFull = `${label}${altSuffix}`;
            const altExisting = domains.find((d) => d.fullAddress.toLowerCase() === altFull.toLowerCase());
            const altPolicy = resolveEffectiveApprovalPolicy(altFull, config, zones);
            const altAvailable = altExisting ? altExisting.status === 'available' : true;
            return {
              fullAddress: altFull,
              suffix: altSuffix,
              zoneSlug: z.fullAddress.trim().toLowerCase().replace(/^\.+|\.+$/g, '').replace(/\./g, '-'),
              available: altAvailable,
              approvalPolicy: altPolicy.effectiveMode,
              salePrice: altExisting ? altExisting.salePrice : z.salePrice || 0,
              currency: altExisting ? altExisting.currency : z.currency || 'USD',
              description: z.description,
              reason: altAvailable ? undefined : '已被注册或暂不可用',
            };
          })
      : [];

    if (!labelCheck.valid) {
      return {
        available: false,
        reason: labelCheck.reason || 'Reserved or invalid prefix',
        label,
        suffix,
        fullAddress,
        approvalPolicy: effectiveMode,
        zonePolicy,
        zoneDescription: matchedZone?.description || '',
        registrationQuota: matchedZone?.registrationQuota || 0,
        domain: null,
        alternatives,
      };
    }

    const existing = domains.find((d) => d.fullAddress.toLowerCase() === fullAddress.toLowerCase());
    if (existing) {
      return {
        available: existing.status === 'available',
        reason: existing.status === 'available' ? undefined : '已被注册或暂不可用',
        label,
        suffix,
        fullAddress,
        approvalPolicy: effectiveMode,
        zonePolicy,
        zoneId: matchedZone?.id,
        zoneDescription: matchedZone?.description || '',
        registrationQuota: matchedZone?.registrationQuota || 0,
        domain: existing,
        alternatives,
      };
    }

    const synthetic: DomainListing = {
      id: `avail_${fullAddress.replace(/[^a-z0-9]/g, '_')}`,
      name: label,
      tld: suffix,
      rootDomain: suffix.replace(/^\./, ''),
      zonePrefix: label,
      fullAddress,
      description: effectiveMode === 'manual'
        ? `${fullAddress} 提交申请后需人工审核，审核通过后开通并配置边缘 DNS。`
        : `${fullAddress} 可免费开通并配置边缘 DNS。`,
      salePrice: matchedZone?.salePrice || 0,
      price: matchedZone?.salePrice || 0,
      currency: 'USD',
      category: matchedZone?.category || 'dev',
      gradientClass: matchedZone?.gradientClass || 'from-blue-500 to-cyan-500',
      letter: (label[0] || 'N').toUpperCase(),
      isPremium: label.length <= 3,
      status: 'available',
      listingType: 'buy_now',
      dnsStatus: 'verified',
      isMarketplaceListed: false,
      allowRegistration: false,
      cfZoneId: matchedZone?.cfZoneId || '',
      approvalPolicy: zonePolicy,
    };

    return {
      available: true,
      label,
      suffix,
      fullAddress,
      approvalPolicy: effectiveMode,
      zonePolicy,
      zoneId: matchedZone?.id,
      zoneDescription: matchedZone?.description || '',
      registrationQuota: matchedZone?.registrationQuota || 0,
      domain: synthetic,
      alternatives,
    };
  },

  async touchUserLastActive(env: CloudflareEnv, userId: string): Promise<boolean> {
    const cleanId = (userId || '').trim();
    if (!cleanId) return false;
    const nowMs = Date.now();
    const prev = storeLastActiveCache.get(cleanId);
    if (prev && nowMs - prev < LAST_ACTIVE_DEDUPE_MS) {
      return false;
    }
    if (!storeLastActiveCache.has(cleanId) && storeLastActiveCache.size >= MAX_LAST_ACTIVE_CACHE) {
      const oldest = storeLastActiveCache.keys().next().value;
      if (oldest !== undefined) storeLastActiveCache.delete(oldest);
    }
    storeLastActiveCache.set(cleanId, nowMs);

    if (env.DB) {
      try {
        await env.DB.prepare('UPDATE users SET last_active_at = CURRENT_TIMESTAMP WHERE id = ?')
          .bind(cleanId)
          .run();
      } catch {
        // Gracefully ignore when column or user is absent in mock D1
      }
      return true;
    }
    const u = getMemoryStore().users.find((x) => x.id === cleanId);
    if (u) {
      u.lastActiveAt = new Date(nowMs).toISOString();
    }
    return true;
  },

  async _validateAndScreenDnsInput(
    env: CloudflareEnv,
    config: SystemConfig,
    user: User,
    params: {
      domainFullAddress: string;
      labelForBrandCheck: string;
      matchedZone?: DomainListing;
      host: string;
      recordType: RecordType;
      value: string;
      isAdmin: boolean;
    }
  ): Promise<{ provider: DnsProviderType; requiresManualReview: boolean; brandMatches: string[] }> {
    const provider = normalizeDnsProvider(params.matchedZone?.dnsProvider);
    if (provider !== 'cloudflare' && params.recordType === 'REDIRECT') {
      throw new Error(`当前后缀（${provider.toUpperCase()}）不支持边缘 302 REDIRECT 记录，请选择 A / AAAA / CNAME / TXT 记录。`);
    }

    const valCheck = ServerValidators.validateDnsValue(params.recordType, params.value);
    if (!valCheck.valid) {
      throw new Error(valCheck.reason || 'DNS 记录值格式不合法');
    }

    let requiresManualReview = false;
    let brandMatches: string[] = [];

    if (!params.isAdmin) {
      const blocked = ServerValidators.isBlockedTarget(params.value, config.security.blockedTargets);
      if (blocked.blocked) {
        throw new Error(`解析目标命中风控黑名单（${blocked.matched}），已被拦截。`);
      }

      const plan = config.plans[user.plan || 'free'];
      const acmeAllowed = Boolean(plan?.allowAcmeTxt) && isAcmeChallengeTxt(params.host, params.recordType);
      if (plan && !plan.allowedRecordTypes.includes(params.recordType) && !acmeAllowed) {
        throw new Error(`当前套餐不支持 ${params.recordType} 记录类型，请升级套餐或开启对应权限。`);
      }

      const brandCheck = checkBrandAndAbuseLabel(params.labelForBrandCheck);
      if (brandCheck.flagged) {
        if (brandCheck.severity === 'review') {
          requiresManualReview = true;
          brandMatches = brandCheck.matches;
        } else {
          await this.logAudit(
            env,
            'Safety Precheck Blocked (Brand/Abuse)',
            user.email || user.id,
            'warning',
            `${params.domainFullAddress} (${params.host}): ${brandCheck.reason}`
          );
          throw new Error(`域名或主机记录命中高危仿冒/违规词库（${brandCheck.matches.join(', ')}），已被安全策略拦截。`);
        }
      }

      const dohTarget = extractTargetForDoh(params.recordType, params.value);
      if (dohTarget) {
        const dohMode = config.security.contentSafety?.dohPrecheckMode || 'family';
        const dohRes = await checkCloudflareSafetyDns(dohTarget, dohMode);
        if (dohRes.blocked) {
          await this.logAudit(
            env,
            'Safety Precheck Blocked (DoH)',
            user.email || user.id,
            'warning',
            `${params.domainFullAddress} -> ${dohTarget}: ${dohRes.reason || 'blocked'}`
          );
          throw new Error(dohRes.reason || '解析目标未通过 Cloudflare 安全 DNS 校验，已被拦截。');
        }
      }
    }

    return { provider, requiresManualReview, brandMatches };
  },

  async registerDomain(
    env: CloudflareEnv,
    user: User,
    input: {
      domainName: string;
      preferredSuffix?: string;
      registrantName: string;
      registrantEmail: string;
      initialRecordType: RecordType;
      initialRecordValue: string;
      paymentMethod?: string;
      paymentAmount?: number;
      isPaid?: boolean;
    }
  ): Promise<{ domainId: string; registration: DomainRegistrationData; order: DomainOrder }> {
    const [config, zones, domains] = await Promise.all([
      this.getConfig(env),
      this.getZones(env),
      this.getDomains(env),
    ]);

    const activeSuffixes = zones
      .filter((z) => z.allowRegistration)
      .map((z) => `.${z.fullAddress.trim().toLowerCase().replace(/^\.+/, '')}`);
    if (!activeSuffixes.length) {
      throw new Error('当前暂未开放域名注册');
    }
    const normalizedPreferred = input.preferredSuffix
      ? `.${input.preferredSuffix.trim().toLowerCase().replace(/^\.+/, '')}`
      : '';
    if (normalizedPreferred && !activeSuffixes.includes(normalizedPreferred)) {
      throw new Error('该域名后缀暂未开放注册');
    }
    const { label, suffix } = splitDomainWithSuffix(input.domainName, normalizedPreferred || undefined, activeSuffixes);
    if (!activeSuffixes.includes(suffix)) {
      throw new Error('该域名后缀暂未开放注册');
    }
    const fullAddress = `${label}${suffix}`;
    const isAdmin = user.role === 'admin';

    const labelCheck = ServerValidators.validateSubdomainLabel(label, config.security.reservedPrefixes);
    if (!labelCheck.valid) {
      throw new Error(labelCheck.reason || '子域名前缀不符合规则或属于保留字');
    }

    const { effectiveMode, matchedZone } = resolveEffectiveApprovalPolicy(fullAddress, config, zones);
    if (!matchedZone || !matchedZone.allowRegistration) {
      throw new Error('该域名后缀暂未开放注册');
    }
    const quota = Number(matchedZone.registrationQuota || 0);
    if (quota > 0) {
      const registrations = await this.getRegistrations(env);
      const used = registrations.filter((registration) => {
        const ownerZone = resolveEffectiveApprovalPolicy(registration.domainName, config, zones).matchedZone;
        return ownerZone?.id === matchedZone.id || ownerZone?.fullAddress === matchedZone.fullAddress;
      }).length;
      if (used >= quota) {
        throw new Error(`该后缀注册配额已满（最多 ${quota} 个域名），请选择其他后缀。`);
      }
    }
    const { provider, requiresManualReview, brandMatches } = await this._validateAndScreenDnsInput(
      env,
      config,
      user,
      {
        domainFullAddress: fullAddress,
        labelForBrandCheck: label,
        matchedZone,
        host: '@',
        recordType: input.initialRecordType,
        value: input.initialRecordValue,
        isAdmin,
      }
    );

    if (!isAdmin) {
      const plan = config.plans[user.plan || 'free'];
      if (plan && plan.maxDomainsPerUser >= 0) {
        const ownedCount = domains.filter((d) => d.ownerId === user.id).length;
        if (ownedCount >= plan.maxDomainsPerUser) {
          throw new Error(`已达到套餐配额上限（最多 ${plan.maxDomainsPerUser} 个域名），请升级 Pro 或释放旧域名。`);
        }
      }
    }

    const existing = domains.find((d) => d.fullAddress.toLowerCase() === fullAddress.toLowerCase());
    if (existing && existing.status !== 'available') {
      throw new Error(`${fullAddress} 已被其他用户抢注。`);
    }

    const serverPrice = Number(existing?.salePrice || 0);
    if (!isAdmin && serverPrice > 0) {
      throw new Error('精选标价域名暂不支持直连免付开通，请走经纪议价或联系管理员');
    }

    const nsRequiresReview = !isAdmin && input.initialRecordType === 'NS';
    const brandRequiresReview = !isAdmin && requiresManualReview;
    const requiresManual =
      (!isAdmin && effectiveMode === 'manual') || nsRequiresReview || brandRequiresReview;
    const regStatus: DomainRegistrationData['status'] = requiresManual ? 'pending_verification' : 'active';

    const lc = config.security.lifecycle || DEFAULT_SECURITY_CONFIG.lifecycle!;
    const price = isAdmin
      ? serverPrice > 0
        ? serverPrice
        : Math.max(0, Number(input.paymentAmount || 0))
      : 0;
    const isPaid = isAdmin ? Boolean(price > 0 || input.isPaid) : false;
    const defaultDays = !isPaid && (user.plan || 'free') === 'free' ? lc.freeDefaultDays : lc.paidDefaultDays;

    const now = new Date();
    const expires = new Date(now.getTime() + Math.max(1, defaultDays) * 86_400_000);
    const domainId = existing?.id || `dom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const regId = `reg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const recId = `rec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const orderId = `ord_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    const proxied =
      provider === 'cloudflare' && ServerValidators.canProxyRecordType(input.initialRecordType);

    let syncStatus: DnsRecord['syncStatus'] = 'paused';
    let cfRecordId: string | null = null;
    let lastError: string | undefined;

    if (!requiresManual) {
      const providerCtx = await this.resolveZoneProviderContext(env, matchedZone, existing);
      const synced = await syncRecordViaProvider(
        env,
        providerCtx.zone,
        fullAddress,
        {
          type: input.initialRecordType,
          value: input.initialRecordValue.trim(),
          ttl: 300,
          proxied,
        },
        providerCtx.credential
      );
      syncStatus = synced.syncStatus;
      cfRecordId = synced.cfRecordId;
      lastError = synced.error;
    }

    const registration: DomainRegistrationData = {
      id: regId,
      domainId,
      domainName: fullAddress,
      ownerId: user.id,
      registeredAt: now.toISOString(),
      expiresAt: expires.toISOString(),
      registrantName: input.registrantName.trim(),
      registrantEmail: input.registrantEmail.trim(),
      initialRecordType: input.initialRecordType,
      initialRecordValue: input.initialRecordValue.trim(),
      status: regStatus,
      isPaid,
      paymentAmount: price,
      renewalCount: 0,
    };

    const dnsRecord: DnsRecord = {
      id: recId,
      domainId,
      host: '@',
      recordType: input.initialRecordType,
      value: input.initialRecordValue.trim(),
      ttl: 300,
      proxied,
      cfRecordId: cfRecordId || undefined,
      syncStatus,
      lastError,
      isActive: !requiresManual,
      lastUpdated: now.toISOString(),
    };

    const order: DomainOrder = {
      id: orderId,
      domainName: fullAddress,
      buyerId: user.id,
      buyerName: registration.registrantName,
      buyerEmail: registration.registrantEmail,
      amount: price,
      currency: 'USD',
      paymentMethod: isPaid ? input.paymentMethod || 'simulated_card' : 'free_tier',
      orderType: 'domain_purchase',
      status: 'paid',
      createdAt: now.toISOString(),
    };

    if (env.DB) {
      await env.DB.prepare(
        `INSERT INTO domains (
          id, name, tld, full_address, root_domain, zone_prefix, description,
          price, sale_price, currency, category, gradient_class, letter,
          is_premium, status, listing_type, dns_status, is_marketplace_listed,
          allow_registration, cf_zone_id, dns_provider, owner_id, registered_date, expiry_date
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'USD', ?, ?, ?, ?, 'sold', 'buy_now', ?, 0, 0, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          status = 'sold', owner_id = excluded.owner_id, dns_status = excluded.dns_status,
          dns_provider = excluded.dns_provider,
          is_marketplace_listed = 0, registered_date = excluded.registered_date, expiry_date = excluded.expiry_date`
      )
        .bind(
          domainId,
          label,
          suffix,
          fullAddress,
          suffix.replace(/^\./, ''),
          label,
          `Registered by ${registration.registrantName}`,
          price,
          price,
          matchedZone?.category || 'dev',
          matchedZone?.gradientClass || 'from-blue-500 to-cyan-500',
          (label[0] || 'N').toUpperCase(),
          label.length <= 3 ? 1 : 0,
          requiresManual ? 'pending' : 'verified',
          matchedZone?.cfZoneId || null,
          provider,
          user.id,
          now.toISOString().split('T')[0],
          expires.toISOString().split('T')[0]
        )
        .run();

      await env.DB.prepare(
        `INSERT INTO registrations (
          id, domain_id, domain_name, owner_id, registrant_name, registrant_email,
          initial_record_type, initial_record_value, status, is_paid, payment_amount, registered_at, expires_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          regId, domainId, fullAddress, user.id, registration.registrantName, registration.registrantEmail,
          registration.initialRecordType, registration.initialRecordValue, regStatus,
          isPaid ? 1 : 0, price, registration.registeredAt, registration.expiresAt
        )
        .run();

      await env.DB.prepare(
        `INSERT INTO domain_records (
          id, domain_id, host, type, value, ttl, proxied, cf_record_id, sync_status, last_error, is_active
        ) VALUES (?, ?, '@', ?, ?, 300, ?, ?, ?, ?, ?)`
      )
        .bind(
          recId, domainId, dnsRecord.recordType, dnsRecord.value, proxied ? 1 : 0,
          cfRecordId, syncStatus, lastError || null, requiresManual ? 0 : 1
        )
        .run();

      await env.DB.prepare(
        `INSERT INTO domain_orders (
          id, domain_name, buyer_id, buyer_name, buyer_email, amount, currency, payment_method, order_type, status
        ) VALUES (?, ?, ?, ?, ?, ?, 'USD', ?, 'domain_purchase', 'paid')`
      )
        .bind(orderId, fullAddress, user.id, order.buyerName, order.buyerEmail, price, order.paymentMethod)
        .run();
    } else {
      const mem = getMemoryStore();
      const idx = mem.domains.findIndex((d) => d.id === domainId);
      const nextDom: DomainListing = {
        ...(existing || {
          id: domainId,
          name: label,
          tld: suffix,
          rootDomain: suffix.replace(/^\./, ''),
          zonePrefix: label,
          fullAddress,
          description: `Registered by ${registration.registrantName}`,
          salePrice: price,
          price,
          currency: 'USD',
          category: matchedZone?.category || 'dev',
          gradientClass: matchedZone?.gradientClass || 'from-blue-500 to-cyan-500',
          letter: (label[0] || 'N').toUpperCase(),
          isPremium: label.length <= 3,
          listingType: 'buy_now',
          allowRegistration: false,
          cfZoneId: matchedZone?.cfZoneId || '',
        }),
        dnsProvider: provider,
        status: 'sold',
        dnsStatus: requiresManual ? 'pending' : 'verified',
        isMarketplaceListed: false,
        ownerId: user.id,
        registeredDate: now.toISOString().split('T')[0],
        expiryDate: expires.toISOString().split('T')[0],
      };
      if (idx >= 0) mem.domains[idx] = nextDom;
      else mem.domains.unshift(nextDom);

      mem.registrations.unshift(registration);
      mem.records.unshift(dnsRecord);
      mem.orders.unshift(order);
    }

    await this.logAudit(
      env,
      nsRequiresReview
        ? 'NS Delegation Pending Review'
        : brandRequiresReview
        ? 'Brand Label Pending Review'
        : requiresManual
        ? 'Register Domain (Pending Review)'
        : 'Register Domain',
      user.email || user.id,
      nsRequiresReview || brandRequiresReview ? 'warning' : 'success',
      brandRequiresReview
        ? `${fullAddress} [${regStatus}] (brand review: ${brandMatches.join(', ')}) (${dnsRecord.recordType} -> ${dnsRecord.value})`
        : `${fullAddress} [${regStatus}] (${dnsRecord.recordType} -> ${dnsRecord.value})`
    );

    return { domainId, registration, order };
  },

  // --- Registrations Lifecycle (Approve / Reject / Suspend / Reactivate / Renew / Release) ---
  async getRegistrations(env: CloudflareEnv, ownerId?: string): Promise<DomainRegistrationData[]> {
    let list: DomainRegistrationData[] = [];
    if (env.DB) {
      const sql = ownerId
        ? 'SELECT * FROM registrations WHERE owner_id = ? ORDER BY registered_at DESC'
        : 'SELECT * FROM registrations ORDER BY registered_at DESC';
      const res = ownerId
        ? await env.DB.prepare(sql).bind(ownerId).all<any>()
        : await env.DB.prepare(sql).all<any>();
      list = (res.results || []).map((r) => ({
        id: r.id,
        domainId: r.domain_id,
        domainName: r.domain_name,
        ownerId: r.owner_id,
        registeredAt: r.registered_at,
        expiresAt: r.expires_at,
        registrantName: r.registrant_name,
        registrantEmail: r.registrant_email,
        initialRecordType: r.initial_record_type || 'REDIRECT',
        initialRecordValue: r.initial_record_value || '',
        status: r.status || 'active',
        suspendReason: r.suspend_reason || undefined,
        isPaid: Boolean(r.is_paid),
        paymentAmount: Number(r.payment_amount || 0),
        renewalCount: Number(r.renewal_count || 0),
        lastRenewedAt: r.last_renewed_at || undefined,
        graceUntil: r.grace_until || undefined,
      }));
    } else {
      const mem = getMemoryStore();
      list = ownerId ? mem.registrations.filter((r) => r.ownerId === ownerId) : mem.registrations;
    }
    return list;
  },

  async _pauseDomainRecords(
    env: CloudflareEnv,
    domainId: string,
    domainName: string,
    providerCtx: { zone: DnsProviderZoneRef; credential: ZoneDnsCredentialResolved },
    operator = 'system:pause'
  ): Promise<{ affectedDnsCount: number; failedDnsCount: number }> {
    const recs = await this.getDomainRecords(env, domainId);
    let affectedDnsCount = 0;
    let failedDnsCount = 0;
    for (const rec of recs) {
      const fqdn = rec.host === '@' ? domainName : `${rec.host}.${domainName}`;
      const revokeRes = await revokeRecordViaProvider(
        env,
        providerCtx.zone,
        fqdn,
        { type: rec.recordType, cfRecordId: rec.cfRecordId },
        providerCtx.credential
      );
      if (revokeRes.ok) {
        if (env.DB) {
          await env.DB.prepare(
            "UPDATE domain_records SET is_active = 0, cf_record_id = NULL, sync_status = 'paused', last_error = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
          )
            .bind(rec.id)
            .run();
        } else {
          rec.isActive = false;
          rec.cfRecordId = undefined;
          rec.syncStatus = 'paused';
          rec.lastError = undefined;
          rec.lastUpdated = new Date().toISOString();
        }
        affectedDnsCount += 1;
      } else {
        const errMsg = revokeRes.error || '上游 DNS 撤销失败';
        if (env.DB) {
          await env.DB.prepare(
            "UPDATE domain_records SET is_active = 0, sync_status = 'failed', last_error = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
          )
            .bind(errMsg, rec.id)
            .run();
        } else {
          rec.isActive = false;
          rec.syncStatus = 'failed';
          rec.lastError = errMsg;
          rec.lastUpdated = new Date().toISOString();
        }
        await this.logAudit(
          env,
          'Upstream DNS Revoke Failed',
          operator,
          'error',
          `Failed to revoke ${fqdn} (${rec.recordType}, cfRecordId=${rec.cfRecordId || 'none'}): ${errMsg}`
        );
        failedDnsCount += 1;
      }
    }
    return { affectedDnsCount, failedDnsCount };
  },

  async _restoreDomainRecords(
    env: CloudflareEnv,
    domainId: string,
    domainName: string,
    providerCtx: { zone: DnsProviderZoneRef; credential: ZoneDnsCredentialResolved; provider: DnsProviderType }
  ): Promise<{ affectedDnsCount: number; failedDnsCount: number }> {
    const recs = await this.getDomainRecords(env, domainId);
    let affectedDnsCount = 0;
    let failedDnsCount = 0;
    for (const rec of recs) {
      const fqdn = rec.host === '@' ? domainName : `${rec.host}.${domainName}`;
      const effectiveProxied = providerCtx.provider === 'cloudflare' ? rec.proxied : false;
      const synced = await syncRecordViaProvider(
        env,
        providerCtx.zone,
        fqdn,
        {
          type: rec.recordType,
          value: rec.value,
          ttl: rec.ttl || 300,
          proxied: effectiveProxied,
          priority: rec.priority,
          cfRecordId: rec.cfRecordId,
        },
        providerCtx.credential
      );
      if (env.DB) {
        await env.DB.prepare(
          'UPDATE domain_records SET is_active = 1, proxied = ?, cf_record_id = ?, sync_status = ?, last_error = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
        )
          .bind(effectiveProxied ? 1 : 0, synced.cfRecordId, synced.syncStatus, synced.error || null, rec.id)
          .run();
      } else {
        rec.isActive = true;
        rec.proxied = effectiveProxied;
        rec.cfRecordId = synced.cfRecordId || undefined;
        rec.syncStatus = synced.syncStatus;
        rec.lastError = synced.error;
        rec.lastUpdated = new Date().toISOString();
      }
      if (synced.syncStatus === 'failed') failedDnsCount += 1;
      else affectedDnsCount += 1;
    }
    return { affectedDnsCount, failedDnsCount };
  },

  async mutateRegistration(
    env: CloudflareEnv,
    id: string,
    action: 'approve' | 'reject' | 'suspend' | 'reactivate' | 'renew',
    operator: string,
    reason?: string,
    days?: number
  ): Promise<{ registration: DomainRegistrationData; affectedDnsCount: number; failedDnsCount: number }> {
    const [regs, domains, zones, config] = await Promise.all([
      this.getRegistrations(env),
      this.getDomains(env),
      this.getZones(env),
      this.getConfig(env),
    ]);
    const reg = regs.find((r) => r.id === id);
    if (!reg) throw new Error('未找到对应的注册记录');

    const dom = domains.find(
      (d) => d.id === reg.domainId || d.fullAddress.toLowerCase() === reg.domainName.toLowerCase()
    );
    const domainId = dom?.id || reg.domainId || '';
    const matchedZone = resolveEffectiveApprovalPolicy(reg.domainName, config, zones).matchedZone;
    const providerCtx = await this.resolveZoneProviderContext(env, matchedZone, dom);

    let affectedDnsCount = 0;
    let failedDnsCount = 0;

    if (action === 'approve' || action === 'reactivate') {
      const restored = await this._restoreDomainRecords(env, domainId, reg.domainName, providerCtx);
      affectedDnsCount = restored.affectedDnsCount;
      failedDnsCount = restored.failedDnsCount;
      reg.status = 'active';
      reg.suspendReason = undefined;
      reg.graceUntil = undefined;
      if (env.DB) {
        await env.DB.prepare(
          "UPDATE registrations SET status = 'active', suspend_reason = NULL, grace_until = NULL WHERE id = ?"
        )
          .bind(id)
          .run();
        if (domainId) {
          await env.DB.prepare("UPDATE domains SET dns_status = 'verified' WHERE id = ?").bind(domainId).run();
        }
      } else if (dom) {
        dom.dnsStatus = 'verified';
      }
      await this.logAudit(
        env,
        action === 'approve' ? 'Approve Registration' : 'Reactivate Domain',
        operator,
        'success',
        `${reg.domainName} activated; restored ${affectedDnsCount} DNS record(s)`
      );
    } else if (action === 'suspend' || action === 'reject') {
      const paused = await this._pauseDomainRecords(env, domainId, reg.domainName, providerCtx, operator);
      affectedDnsCount = paused.affectedDnsCount;
      failedDnsCount = paused.failedDnsCount;
      reg.status = 'suspended';
      reg.suspendReason = reason?.trim() || (action === 'reject' ? '审核未通过' : '违反平台使用条款');
      if (env.DB) {
        await env.DB.prepare("UPDATE registrations SET status = 'suspended', suspend_reason = ? WHERE id = ?")
          .bind(reg.suspendReason, id)
          .run();
        if (domainId) {
          await env.DB.prepare("UPDATE domains SET dns_status = 'pending' WHERE id = ?").bind(domainId).run();
        }
      } else if (dom) {
        dom.dnsStatus = 'pending';
      }
      await this.deactivateHostedGeoAsset(env, reg.domainName);
      await this.logAudit(
        env,
        action === 'reject' ? 'Reject Registration' : 'Suspend Domain',
        operator,
        failedDnsCount > 0 ? 'error' : 'warning',
        `${reg.domainName} suspended (${reg.suspendReason}); paused ${affectedDnsCount} live DNS record(s)${failedDnsCount > 0 ? `, failed to revoke ${failedDnsCount} record(s)` : ''}`
      );
    } else if (action === 'renew') {
      const lc = config.security.lifecycle || DEFAULT_SECURITY_CONFIG.lifecycle!;
      const renewDays =
        typeof days === 'number' && Number.isFinite(days) && days > 0
          ? Math.max(1, Math.min(3650, Math.round(days)))
          : lc.paidDefaultDays;
      const baseMs = Math.max(new Date(reg.expiresAt || Date.now()).getTime() || Date.now(), Date.now());
      const nextExp = new Date(baseMs + renewDays * 86_400_000);
      const nowIso = new Date().toISOString();
      const wasExpired = reg.status === 'expired';
      const isSuspended = reg.status === 'suspended';

      reg.expiresAt = nextExp.toISOString();
      reg.renewalCount = (reg.renewalCount || 0) + 1;
      reg.lastRenewedAt = nowIso;
      reg.graceUntil = undefined;

      if (wasExpired) {
        const restored = await this._restoreDomainRecords(env, domainId, reg.domainName, providerCtx);
        affectedDnsCount = restored.affectedDnsCount;
        failedDnsCount = restored.failedDnsCount;
        reg.status = 'active';
      }
      // Red line: if reg.status === 'suspended', NEVER restore DNS or change status to 'active'

      if (env.DB) {
        await env.DB.prepare(
          `UPDATE registrations
           SET expires_at = ?, renewal_count = ?, last_renewed_at = ?, grace_until = NULL, status = ?
           WHERE id = ?`
        )
          .bind(reg.expiresAt, reg.renewalCount, nowIso, reg.status, id)
          .run();
        if (domainId) {
          await env.DB.prepare(
            wasExpired
              ? "UPDATE domains SET expiry_date = ?, dns_status = 'verified' WHERE id = ?"
              : 'UPDATE domains SET expiry_date = ? WHERE id = ?'
          )
            .bind(reg.expiresAt.split('T')[0], domainId)
            .run();
        }
      } else if (dom) {
        dom.expiryDate = reg.expiresAt.split('T')[0];
        if (wasExpired && !isSuspended) dom.dnsStatus = 'verified';
      }

      await this.logAudit(
        env,
        `Renew Domain (+${renewDays}d)`,
        operator,
        'success',
        `Renewed ${reg.domainName} until ${reg.expiresAt.split('T')[0]}${wasExpired ? ` (restored ${affectedDnsCount} DNS record(s))` : isSuspended ? ' (kept suspended)' : ''}`
      );
    }

    return { registration: reg, affectedDnsCount, failedDnsCount };
  },

  async renewUserDomain(
    env: CloudflareEnv,
    user: User,
    domainIdOrRegId: string
  ): Promise<{ registration: DomainRegistrationData; affectedDnsCount: number; failedDnsCount: number }> {
    const cleanId = (domainIdOrRegId || '').trim();
    if (!cleanId) throw new Error('缺少域名 ID（domainId）');

    const [regs, domains, zones, config] = await Promise.all([
      this.getRegistrations(env),
      this.getDomains(env),
      this.getZones(env),
      this.getConfig(env),
    ]);

    const dom = domains.find((d) => d.id === cleanId || d.fullAddress.toLowerCase() === cleanId.toLowerCase());
    const reg = regs.find(
      (r) =>
        r.domainId === cleanId ||
        r.id === cleanId ||
        (dom && (r.domainId === dom.id || r.domainName.toLowerCase() === dom.fullAddress.toLowerCase()))
    );
    if (!reg) throw new Error('未找到对应的域名注册记录');
    if (reg.ownerId !== user.id) {
      throw new Error('无权操作他人名下的域名续期');
    }

    // Asset safety red line 2: suspended domains can NEVER be self-renewed to restore DNS
    if (reg.status === 'suspended') {
      throw new Error('违规挂起的域名严禁通过自助续期恢复解析，请联系平台管理员处理。');
    }
    if (reg.status === 'pending_verification') {
      throw new Error('待审核状态的域名暂不支持自助续期。');
    }

    const lc = config.security.lifecycle || DEFAULT_SECURITY_CONFIG.lifecycle!;
    if (lc.expiryMode === 'never_expire' && reg.status !== 'expired') {
      throw new Error('当前平台处于永不过期模式，您的域名长期有效无需手动续期。');
    }

    const nowMs = Date.now();
    const expMs = Date.parse(reg.expiresAt);
    const remainingDays = Number.isFinite(expMs) ? (expMs - nowMs) / 86_400_000 : 0;

    if (reg.status !== 'expired' && remainingDays > lc.renewWindowDays) {
      throw new Error(
        `距离到期还有 ${Math.ceil(remainingDays)} 天，仅在到期前 ${lc.renewWindowDays} 天内或过期宽限期内开放免费续期。`
      );
    }

    const renewDays = Math.max(1, lc.freeDefaultDays || 180);
    const domainId = dom?.id || reg.domainId || '';
    const matchedZone = resolveEffectiveApprovalPolicy(reg.domainName, config, zones).matchedZone;
    const providerCtx = await this.resolveZoneProviderContext(env, matchedZone, dom);

    const baseMs = Math.max(Number.isFinite(expMs) ? expMs : nowMs, nowMs);
    const nextExp = new Date(baseMs + renewDays * 86_400_000);
    const nowIso = new Date(nowMs).toISOString();
    const wasExpired = reg.status === 'expired';

    let affectedDnsCount = 0;
    let failedDnsCount = 0;
    if (wasExpired && domainId) {
      const restored = await this._restoreDomainRecords(env, domainId, reg.domainName, providerCtx);
      affectedDnsCount = restored.affectedDnsCount;
      failedDnsCount = restored.failedDnsCount;
    }

    reg.expiresAt = nextExp.toISOString();
    reg.status = 'active';
    reg.renewalCount = (reg.renewalCount || 0) + 1;
    reg.lastRenewedAt = nowIso;
    reg.graceUntil = undefined;

    if (env.DB) {
      await env.DB.prepare(
        `UPDATE registrations
         SET expires_at = ?, status = 'active', renewal_count = ?, last_renewed_at = ?, grace_until = NULL
         WHERE id = ?`
      )
        .bind(reg.expiresAt, reg.renewalCount, nowIso, reg.id)
        .run();
      if (domainId) {
        await env.DB.prepare("UPDATE domains SET expiry_date = ?, dns_status = 'verified' WHERE id = ?")
          .bind(reg.expiresAt.split('T')[0], domainId)
          .run();
      }
    } else if (dom) {
      dom.expiryDate = reg.expiresAt.split('T')[0];
      dom.dnsStatus = 'verified';
    }

    await this.logAudit(
      env,
      'User Self-Renew Domain',
      user.email || user.id,
      'success',
      `${reg.domainName} renewed +${renewDays}d until ${reg.expiresAt.split('T')[0]}${wasExpired ? ` (restored ${affectedDnsCount} DNS record(s))` : ''}`
    );

    return { registration: reg, affectedDnsCount, failedDnsCount };
  },

  async reconcileExpiredDomains(
    env: CloudflareEnv,
    limit = 10
  ): Promise<{
    skipped: boolean;
    reason?: string;
    checked: number;
    autoRenewed: number;
    expiredPaused: number;
    released: number;
  }> {
    const batchLimit = Math.max(1, Math.min(10, Math.floor(limit || 10)));
    const nowMs = Date.now();
    if (env.DB) {
      const rateLimitCutoffSec = Math.floor(nowMs / 1000) - 2 * 86400;
      await env.DB.prepare('DELETE FROM api_rate_limits WHERE window_start < ?')
        .bind(rateLimitCutoffSec)
        .run()
        .catch(() => {});
    }

    const config = await this.getConfig(env);
    const lc = config.security.lifecycle || DEFAULT_SECURITY_CONFIG.lifecycle!;

    if (lc.expiryMode === 'never_expire') {
      return {
        skipped: true,
        reason: 'never_expire',
        checked: 0,
        autoRenewed: 0,
        expiredPaused: 0,
        released: 0,
      };
    }

    const [regs, domains, zones, users] = await Promise.all([
      this.getRegistrations(env),
      this.getDomains(env),
      this.getZones(env),
      this.getUsers(env),
    ]);

    const nowIso = new Date(nowMs).toISOString();
    const graceDays = Math.max(0, lc.graceDays ?? 14);
    const activeWindowMs = Math.max(1, lc.renewWindowDays ?? 30) * 86_400_000;
    const freeDays = Math.max(1, lc.freeDefaultDays ?? 180);

    // Asset safety red line 1: ONLY process unpaid free domains (isPaid === false)
    const candidates = regs
      .filter((r) => {
        if (r.isPaid) return false;
        if (r.status === 'active') {
          const expMs = Date.parse(r.expiresAt);
          return Number.isFinite(expMs) && expMs <= nowMs;
        }
        if (r.status === 'expired') {
          const graceMs = r.graceUntil
            ? Date.parse(r.graceUntil)
            : Date.parse(r.expiresAt) + graceDays * 86_400_000;
          return Number.isFinite(graceMs) && graceMs <= nowMs;
        }
        return false;
      })
      .sort((a, b) => Date.parse(a.expiresAt) - Date.parse(b.expiresAt))
      .slice(0, batchLimit);

    let lastActiveMap = new Map<string, number>();
    if (lc.expiryMode === 'auto_active' && candidates.some((c) => c.status === 'active')) {
      if (env.DB) {
        try {
          const ownerIds = Array.from(new Set(candidates.map((c) => c.ownerId).filter(Boolean)));
          for (const oid of ownerIds) {
            const uRow = await env.DB.prepare('SELECT id, last_active_at FROM users WHERE id = ?')
              .bind(oid)
              .first<{ id: string; last_active_at: string | null }>();
            if (uRow?.last_active_at) {
              const parsed = Date.parse(uRow.last_active_at);
              if (Number.isFinite(parsed)) lastActiveMap.set(oid, parsed);
            }
          }
        } catch {
          // ignore if column unavailable
        }
      } else {
        for (const u of users) {
          if (u.lastActiveAt) {
            const parsed = Date.parse(u.lastActiveAt);
            if (Number.isFinite(parsed)) lastActiveMap.set(u.id, parsed);
          }
        }
      }
    }

    let checked = 0;
    let autoRenewed = 0;
    let expiredPaused = 0;
    let released = 0;

    for (const reg of candidates) {
      checked += 1;
      const dom = domains.find(
        (d) => d.id === reg.domainId || d.fullAddress.toLowerCase() === reg.domainName.toLowerCase()
      );
      const domainId = dom?.id || reg.domainId || '';
      const matchedZone = resolveEffectiveApprovalPolicy(reg.domainName, config, zones).matchedZone;
      const providerCtx = await this.resolveZoneProviderContext(env, matchedZone, dom);

      if (reg.status === 'active') {
        const lastActiveMs = lastActiveMap.get(reg.ownerId);
        if (
          lc.expiryMode === 'auto_active' &&
          lastActiveMs !== undefined &&
          nowMs - lastActiveMs <= activeWindowMs
        ) {
          const expMs = Date.parse(reg.expiresAt);
          const nextExpIso = new Date(Math.max(expMs, nowMs) + freeDays * 86_400_000).toISOString();
          reg.expiresAt = nextExpIso;
          reg.renewalCount = (reg.renewalCount || 0) + 1;
          reg.lastRenewedAt = nowIso;
          reg.graceUntil = undefined;
          if (env.DB) {
            await env.DB.prepare(
              'UPDATE registrations SET expires_at = ?, renewal_count = ?, last_renewed_at = ?, grace_until = NULL WHERE id = ?'
            )
              .bind(nextExpIso, reg.renewalCount, nowIso, reg.id)
              .run();
            if (domainId) {
              await env.DB.prepare('UPDATE domains SET expiry_date = ? WHERE id = ?')
                .bind(nextExpIso.split('T')[0], domainId)
                .run();
            }
          } else if (dom) {
            dom.expiryDate = nextExpIso.split('T')[0];
          }
          await this.logAudit(
            env,
            'Auto-Renew Active Domain',
            'system:expiry-reconciler',
            'info',
            `${reg.domainName} auto-renewed +${freeDays}d due to recent user activity`
          );
          autoRenewed += 1;
          continue;
        }

        // Transition active -> expired, pause DNS, and set grace_until from actual pause time
        const computedGraceMs = nowMs + graceDays * 86_400_000;
        const existingGraceMs = reg.graceUntil ? Date.parse(reg.graceUntil) : 0;
        const graceUntilIso = new Date(
          Math.max(computedGraceMs, Number.isFinite(existingGraceMs) ? existingGraceMs : 0)
        ).toISOString();

        const pauseRes = domainId
          ? await this._pauseDomainRecords(env, domainId, reg.domainName, providerCtx, 'system:expiry-reconciler')
          : { affectedDnsCount: 0, failedDnsCount: 0 };
        reg.status = 'expired';
        reg.graceUntil = graceUntilIso;

        if (env.DB) {
          await env.DB.prepare("UPDATE registrations SET status = 'expired', grace_until = ? WHERE id = ?")
            .bind(graceUntilIso, reg.id)
            .run();
          if (domainId) {
            await env.DB.prepare("UPDATE domains SET dns_status = 'pending' WHERE id = ?")
              .bind(domainId)
              .run();
          }
        } else if (dom) {
          dom.dnsStatus = 'pending';
        }
        await this.deactivateHostedGeoAsset(env, reg.domainName);

        await this.logAudit(
          env,
          'Expire Domain (Grace Period)',
          'system:expiry-reconciler',
          pauseRes.failedDnsCount > 0 ? 'error' : 'warning',
          `${reg.domainName} expired; paused ${pauseRes.affectedDnsCount} DNS record(s)${pauseRes.failedDnsCount > 0 ? `, failed ${pauseRes.failedDnsCount}` : ''}; grace until ${graceUntilIso.split('T')[0]}`
        );
        expiredPaused += 1;
      } else if (reg.status === 'expired') {
        try {
          await this.releaseRegistration(env, reg.id, 'system:expiry-reconciler');
          released += 1;
        } catch (err: any) {
          await this.logAudit(
            env,
            'Expiry Release Aborted',
            'system:expiry-reconciler',
            'error',
            `Skipped release of ${reg.domainName}: ${err?.message || 'upstream revoke failed'}`
          );
        }
      }
    }

    return { skipped: false, checked, autoRenewed, expiredPaused, released };
  },

  async releaseRegistration(env: CloudflareEnv, id: string, operator: string): Promise<void> {
    const regs = await this.getRegistrations(env);
    const reg = regs.find((r) => r.id === id);
    if (!reg) return;

    const [domains, zones] = await Promise.all([this.getDomains(env), this.getZones(env)]);
    const dom = domains.find(
      (d) => d.id === reg.domainId || d.fullAddress.toLowerCase() === reg.domainName.toLowerCase()
    );
    const domainId = dom?.id || reg.domainId || '';
    const matchedZone = resolveEffectiveApprovalPolicy(reg.domainName, undefined, zones).matchedZone;
    const providerCtx = await this.resolveZoneProviderContext(env, matchedZone, dom);

    const recs = await this.getDomainRecords(env, domainId);
    const revokeFailures: string[] = [];
    for (const rec of recs) {
      const fqdn = rec.host === '@' ? reg.domainName : `${rec.host}.${reg.domainName}`;
      const revokeRes = await revokeRecordViaProvider(
        env,
        providerCtx.zone,
        fqdn,
        { type: rec.recordType, cfRecordId: rec.cfRecordId },
        providerCtx.credential
      );
      if (!revokeRes.ok) {
        revokeFailures.push(`${fqdn} (${rec.recordType}): ${revokeRes.error || '上游 DNS 撤销失败'}`);
      }
    }

    if (revokeFailures.length > 0) {
      const detail = `中止释放 ${reg.domainName}，上游 DNS 记录撤销失败（已保留数据库记录防孤儿）：${revokeFailures.join('; ')}`;
      await this.logAudit(env, 'Force Release Aborted (Upstream Revoke Failed)', operator, 'error', detail);
      throw new Error(detail);
    }

    if (env.DB) {
      const db = env.DB;
      const statements = [deactivateHostedAssetStatement(db, reg.domainName)];
      if (domainId) {
        statements.push(
          db.prepare('DELETE FROM domain_records WHERE domain_id = ?').bind(domainId),
          db.prepare("UPDATE domains SET status = 'available', owner_id = NULL WHERE id = ?").bind(domainId)
        );
      }
      statements.push(db.prepare('DELETE FROM registrations WHERE id = ?').bind(id));
      const results = await db.batch(statements);
      if (results.length !== statements.length || statements.some((_, i) => !results[i]?.success)) {
        throw new Error('D1 domain release failed');
      }
    } else {
      await this.deactivateHostedGeoAsset(env, reg.domainName);
      const mem = getMemoryStore();
      mem.records = mem.records.filter((r) => r.domainId !== domainId);
      mem.registrations = mem.registrations.filter((r) => r.id !== id);
      if (dom) {
        dom.status = 'available';
        dom.ownerId = undefined;
      }
    }
    await this.logAudit(
      env,
      'Force Release Domain',
      operator,
      'warning',
      `Released ${reg.domainName} and purged ${recs.length} DNS record(s)`
    );
  },

  // --- DNS Records & Global DNS Monitor ---
  async getDomainRecords(env: CloudflareEnv, domainId: string): Promise<DnsRecord[]> {
    if (env.DB) {
      const res = await env.DB.prepare(
        'SELECT * FROM domain_records WHERE domain_id = ? ORDER BY updated_at DESC'
      )
        .bind(domainId)
        .all<any>();
      return (res.results || []).map((r) => ({
        id: r.id,
        domainId: r.domain_id,
        host: r.host || '@',
        recordType: r.type as RecordType,
        value: r.value,
        ttl: Number(r.ttl || 300),
        proxied: Boolean(r.proxied),
        priority: r.priority ?? undefined,
        cfRecordId: r.cf_record_id || undefined,
        syncStatus: (r.sync_status || 'synced') as DnsRecord['syncStatus'],
        lastError: r.last_error || undefined,
        isActive: Boolean(r.is_active),
        lastUpdated: r.updated_at || new Date().toISOString(),
      }));
    }
    return getMemoryStore().records.filter((r) => r.domainId === domainId);
  },

  async saveDomainRecord(
    env: CloudflareEnv,
    user: User,
    input: {
      id?: string;
      domainId: string;
      host?: string;
      recordType: RecordType;
      value: string;
      ttl?: number;
      proxied?: boolean;
      priority?: number;
      allowDuplicateTxt?: boolean;
    }
  ): Promise<DnsRecord> {
    const [config, domains, regs, zones] = await Promise.all([
      this.getConfig(env),
      this.getDomains(env),
      this.getRegistrations(env),
      this.getZones(env),
    ]);

    const dom = domains.find((d) => d.id === input.domainId);
    if (!dom) throw new Error('未找到目标域名');

    const isAdmin = user.role === 'admin';
    if (!isAdmin && dom.ownerId !== user.id) {
      throw new Error('无权修改该域名的 DNS 解析记录');
    }

    const reg = regs.find(
      (r) => r.domainId === dom.id || r.domainName.toLowerCase() === dom.fullAddress.toLowerCase()
    );
    if (!isAdmin && reg) {
      if (reg.status === 'expired') {
        throw new Error('当前域名已过期（处于宽限期），请先完成续期恢复后再修改或新增解析记录。');
      }
      if (reg.status === 'suspended' || reg.status === 'pending_verification') {
        throw new Error('当前域名处于挂起或待审核状态，暂不可修改解析记录');
      }
    }

    const hostCheck = Validators.validateDnsHost(input.host || '@');
    if (!hostCheck.valid) {
      throw new Error(hostCheck.reason || 'DNS 主机记录格式不合法');
    }
    const host = hostCheck.normalized;
    const cleanVal = input.value.trim();

    const MULTI_VALUE_TYPES: RecordType[] = ['TXT', 'A', 'AAAA', 'MX', 'NS'];
    const MAX_RECORDS_BY_PLAN: Record<UserPlan, number> = {
      free: 10,
      pro: 50,
      enterprise: 200,
    };

    const existingRecs = await this.getDomainRecords(env, dom.id);
    const isMultiValueType = MULTI_VALUE_TYPES.includes(input.recordType);
    const shouldInsertNew = Boolean(input.allowDuplicateTxt) && isMultiValueType && !input.id;
    const existing = !shouldInsertNew && input.id ? existingRecs.find((r) => r.id === input.id) : undefined;
    const recId = existing?.id || `rec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    if (!existing && !isAdmin) {
      const userPlan: UserPlan = user.plan === 'pro' || user.plan === 'enterprise' ? user.plan : 'free';
      const maxRecords = MAX_RECORDS_BY_PLAN[userPlan];
      if (existingRecs.length >= maxRecords) {
        throw new Error(`当前套餐（${userPlan}）单域名最多支持 ${maxRecords} 条 DNS 记录，请删除旧记录或升级套餐。`);
      }
    }

    const sameHostOthers = existingRecs.filter(
      (r) => r.id !== recId && (r.host || '@').toLowerCase() === host
    );
    if (input.recordType === 'CNAME') {
      if (sameHostOthers.some((r) => r.recordType === 'CNAME')) {
        throw new Error(`主机记录 "${host}" 下已存在 CNAME 记录，禁止同时存在多条 CNAME，请修改原记录或使用 upsert: true 覆盖。`);
      }
      if (sameHostOthers.length > 0) {
        throw new Error(`根据 RFC 1034 规范，主机记录 "${host}" 下的 CNAME 不可与其他类型记录并存，请先删除冲突记录。`);
      }
    } else {
      if (sameHostOthers.some((r) => r.recordType === 'CNAME')) {
        throw new Error(`根据 RFC 1034 规范，主机记录 "${host}" 下已存在 CNAME 记录，不可与其他类型记录并存，请先删除或替换该 CNAME 记录。`);
      }
      if (input.recordType === 'REDIRECT' && sameHostOthers.some((r) => r.recordType === 'REDIRECT')) {
        throw new Error(`主机记录 "${host}" 下已存在 REDIRECT 记录，禁止同时存在多条 REDIRECT，请修改原记录或使用 upsert: true 覆盖。`);
      }
      if (!isMultiValueType && sameHostOthers.some((r) => r.recordType === input.recordType)) {
        throw new Error(`主机记录 "${host}" 下的 ${input.recordType} 记录不支持同 host 多条并存，请修改原记录或使用 upsert: true 覆盖。`);
      }
    }

    const matchedZone = resolveEffectiveApprovalPolicy(dom.fullAddress, config, zones).matchedZone;
    const brandLabel = host === '@' ? dom.fullAddress : host;

    const { provider, requiresManualReview, brandMatches } = await this._validateAndScreenDnsInput(
      env,
      config,
      user,
      {
        domainFullAddress: dom.fullAddress,
        labelForBrandCheck: brandLabel,
        matchedZone,
        host,
        recordType: input.recordType,
        value: cleanVal,
        isAdmin,
      }
    );

    const fqdn = host === '@' ? dom.fullAddress : `${host}.${dom.fullAddress}`;
    if (requiresManualReview) {
      await this.logAudit(
        env,
        'Safety Precheck Review Alert (Brand)',
        user.email || user.id,
        'warning',
        `${fqdn} ${input.recordType} -> ${cleanVal} (matched review brand keyword: ${brandMatches.join(', ')})`
      );
    }

    const proxied =
      provider === 'cloudflare' && ServerValidators.canProxyRecordType(input.recordType)
        ? Boolean(input.proxied)
        : false;

    const nsRequiresReview = !isAdmin && input.recordType === 'NS';
    let synced: { syncStatus: DnsRecord['syncStatus']; cfRecordId: string | null; error?: string };

    if (nsRequiresReview) {
      synced = { syncStatus: 'paused' as any, cfRecordId: existing?.cfRecordId || null };
      if (reg) {
        reg.status = 'pending_verification';
        if (env.DB) {
          await env.DB.prepare("UPDATE registrations SET status = 'pending_verification' WHERE id = ?")
            .bind(reg.id)
            .run();
          await env.DB.prepare("UPDATE domains SET dns_status = 'pending' WHERE id = ?")
            .bind(dom.id)
            .run();
        } else {
          dom.dnsStatus = 'pending';
        }
      }
    } else {
      const providerCtx = await this.resolveZoneProviderContext(env, matchedZone, dom);
      synced = await syncRecordViaProvider(
        env,
        providerCtx.zone,
        fqdn,
        {
          type: input.recordType,
          value: cleanVal,
          ttl: Number(input.ttl || 300),
          proxied,
          priority: input.priority,
          cfRecordId: existing?.cfRecordId,
        },
        providerCtx.credential
      );
    }

    const saved: DnsRecord = {
      id: recId,
      domainId: dom.id,
      host,
      recordType: input.recordType,
      value: cleanVal,
      ttl: Number(input.ttl || 300),
      proxied,
      priority: input.priority,
      cfRecordId: synced.cfRecordId || undefined,
      syncStatus: synced.syncStatus,
      lastError: synced.error,
      isActive: !nsRequiresReview,
      lastUpdated: new Date().toISOString(),
    };

    if (env.DB) {
      await env.DB.prepare(
        `INSERT INTO domain_records (
          id, domain_id, host, type, value, ttl, proxied, priority, cf_record_id, sync_status, last_error, is_active, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(id) DO UPDATE SET
          host = excluded.host, type = excluded.type, value = excluded.value, ttl = excluded.ttl,
          proxied = excluded.proxied, priority = excluded.priority, cf_record_id = excluded.cf_record_id,
          sync_status = excluded.sync_status, last_error = excluded.last_error, is_active = excluded.is_active, updated_at = CURRENT_TIMESTAMP`
      )
        .bind(
          saved.id, saved.domainId, saved.host, saved.recordType, saved.value, saved.ttl,
          saved.proxied ? 1 : 0, saved.priority ?? null, saved.cfRecordId || null,
          saved.syncStatus, saved.lastError || null, saved.isActive ? 1 : 0
        )
        .run();
    } else {
      const mem = getMemoryStore();
      const idx = mem.records.findIndex((r) => r.id === saved.id);
      if (idx >= 0) mem.records[idx] = saved;
      else mem.records.unshift(saved);
    }

    await this.logAudit(
      env,
      nsRequiresReview ? 'NS Delegation Pending Review' : 'Save DNS Record',
      user.email || user.id,
      nsRequiresReview ? 'warning' : saved.syncStatus === 'failed' ? 'error' : 'success',
      `${fqdn} ${saved.recordType} -> ${saved.value} [${saved.syncStatus}]`
    );
    return saved;
  },

  async deleteDomainRecord(env: CloudflareEnv, user: User, domainId: string, recordId: string, reason?: string): Promise<void> {
    const [domains, zones, regs] = await Promise.all([
      this.getDomains(env),
      this.getZones(env),
      this.getRegistrations(env),
    ]);
    const dom = domains.find((d) => d.id === domainId);
    if (!dom) throw new Error('未找到目标域名');

    const isAdmin = user.role === 'admin';
    if (!isAdmin && dom.ownerId !== user.id) throw new Error('无权删除该 DNS 记录');

    const reg = regs.find(
      (r) => r.domainId === dom.id || r.domainName.toLowerCase() === dom.fullAddress.toLowerCase()
    );
    if (!isAdmin && reg) {
      if (reg.status === 'expired') {
        throw new Error('当前域名已过期（处于宽限期），请先完成续期后再修改或删除解析记录。');
      }
      if (reg.status === 'suspended' || reg.status === 'pending_verification') {
        throw new Error('当前域名处于挂起或待审核状态，暂不可删除解析记录');
      }
    }

    const recs = await this.getDomainRecords(env, domainId);
    const target = recs.find((r) => r.id === recordId);
    if (!target) return;

    const fqdn = target.host === '@' ? dom.fullAddress : `${target.host}.${dom.fullAddress}`;
    const matchedZone = resolveEffectiveApprovalPolicy(dom.fullAddress, undefined, zones).matchedZone;
    const providerCtx = await this.resolveZoneProviderContext(env, matchedZone, dom);
    const revokeRes = await revokeRecordViaProvider(
      env,
      providerCtx.zone,
      fqdn,
      { type: target.recordType, cfRecordId: target.cfRecordId },
      providerCtx.credential
    );
    if (!revokeRes.ok) {
      const errMsg = revokeRes.error || '上游 DNS 记录撤销失败，已保留本地记录';
      if (env.DB) {
        await env.DB.prepare("UPDATE domain_records SET sync_status = 'failed', last_error = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
          .bind(errMsg, recordId)
          .run();
      } else {
        target.syncStatus = 'failed';
        target.lastError = errMsg;
      }
      await this.logAudit(env, 'Delete DNS Record Failed', user.email || user.id, 'error', `${fqdn} (${target.recordType}): ${errMsg}`);
      throw new Error(errMsg);
    }

    if (env.DB) {
      await env.DB.prepare('DELETE FROM domain_records WHERE id = ?').bind(recordId).run();
    } else {
      const mem = getMemoryStore();
      mem.records = mem.records.filter((r) => r.id !== recordId);
    }

    await this.logAudit(
      env,
      reason ? 'Force Delete DNS Record' : 'Delete DNS Record',
      user.email || user.id,
      reason ? 'warning' : 'info',
      `${fqdn} ${target.recordType} -> ${target.value}${reason ? ` (原因: ${reason})` : ''}`
    );
  },

  async getGlobalDnsRecords(env: CloudflareEnv): Promise<{
    records: GlobalDnsRecord[];
    summary: { total: number; synced: number; failed: number; paused: number; pending: number };
  }> {
    const [domains, regs, users, zones] = await Promise.all([
      this.getDomains(env),
      this.getRegistrations(env),
      this.getUsers(env),
      this.getZones(env),
    ]);

    let allRecords: DnsRecord[] = [];
    if (env.DB) {
      const res = await env.DB.prepare('SELECT * FROM domain_records ORDER BY updated_at DESC').all<any>();
      allRecords = (res.results || []).map((r) => ({
        id: r.id,
        domainId: r.domain_id,
        host: r.host || '@',
        recordType: r.type as RecordType,
        value: r.value,
        ttl: Number(r.ttl || 300),
        proxied: Boolean(r.proxied),
        priority: r.priority ?? undefined,
        cfRecordId: r.cf_record_id || undefined,
        syncStatus: (r.sync_status || 'synced') as DnsRecord['syncStatus'],
        lastError: r.last_error || undefined,
        isActive: Boolean(r.is_active),
        lastUpdated: r.updated_at || new Date().toISOString(),
      }));
    } else {
      allRecords = getMemoryStore().records;
    }

    const joined: GlobalDnsRecord[] = allRecords.map((rec) => {
      const dom = domains.find((d) => d.id === rec.domainId);
      const fullAddress = dom?.fullAddress || 'unknown.niux.com';
      const reg = regs.find((r) => r.domainId === rec.domainId || r.domainName.toLowerCase() === fullAddress.toLowerCase());
      const owner = users.find((u) => u.id === (dom?.ownerId || reg?.ownerId));
      const matchedZone = resolveEffectiveApprovalPolicy(fullAddress, undefined, zones).matchedZone;
      return {
        ...rec,
        domainFullAddress: fullAddress,
        fqdn: rec.host === '@' ? fullAddress : `${rec.host}.${fullAddress}`,
        ownerId: dom?.ownerId || reg?.ownerId || '',
        ownerName: reg?.registrantName || owner?.name || 'Unknown',
        ownerEmail: reg?.registrantEmail || owner?.email || '',
        registrationStatus: reg?.status || 'active',
        cfZoneId: dom?.cfZoneId || matchedZone?.cfZoneId || '',
      };
    });

    const summary = {
      total: joined.length,
      synced: joined.filter((r) => r.syncStatus === 'synced').length,
      failed: joined.filter((r) => r.syncStatus === 'failed').length,
      paused: joined.filter((r) => r.syncStatus === 'paused').length,
      pending: joined.filter((r) => r.syncStatus === 'pending' || r.syncStatus === 'local').length,
    };

    return { records: joined, summary };
  },

  async retryGlobalDnsRecord(env: CloudflareEnv, recordId: string, operator: string): Promise<GlobalDnsRecord | null> {
    const [{ records }, zones, domains] = await Promise.all([
      this.getGlobalDnsRecords(env),
      this.getZones(env),
      this.getDomains(env),
    ]);
    const target = records.find((r) => r.id === recordId);
    if (!target) return null;

    const dom = domains.find((d) => d.id === target.domainId);
    const matchedZone = resolveEffectiveApprovalPolicy(target.domainFullAddress, undefined, zones).matchedZone;
    const providerCtx = await this.resolveZoneProviderContext(env, matchedZone, dom);
    const effectiveProxied = providerCtx.provider === 'cloudflare' ? target.proxied : false;

    const synced = await syncRecordViaProvider(
      env,
      providerCtx.zone,
      target.fqdn,
      {
        type: target.recordType,
        value: target.value,
        ttl: target.ttl || 300,
        proxied: effectiveProxied,
        priority: target.priority,
        cfRecordId: target.cfRecordId,
      },
      providerCtx.credential
    );

    if (env.DB) {
      await env.DB.prepare(
        'UPDATE domain_records SET is_active = 1, proxied = ?, cf_record_id = ?, sync_status = ?, last_error = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
      )
        .bind(effectiveProxied ? 1 : 0, synced.cfRecordId, synced.syncStatus, synced.error || null, recordId)
        .run();
    } else {
      const raw = getMemoryStore().records.find((r) => r.id === recordId);
      if (raw) {
        raw.isActive = true;
        raw.proxied = effectiveProxied;
        raw.cfRecordId = synced.cfRecordId || undefined;
        raw.syncStatus = synced.syncStatus;
        raw.lastError = synced.error;
        raw.lastUpdated = new Date().toISOString();
      }
    }

    await this.logAudit(
      env,
      'Retry DNS Sync',
      operator,
      synced.syncStatus === 'failed' ? 'error' : 'success',
      `Retried ${target.fqdn} (${target.recordType}) -> ${synced.syncStatus}`
    );

    return { ...target, proxied: effectiveProxied, syncStatus: synced.syncStatus, cfRecordId: synced.cfRecordId || undefined, lastError: synced.error };
  },

  async toggleGlobalDnsPause(env: CloudflareEnv, recordId: string, pause: boolean, operator: string): Promise<void> {
    const [{ records }, zones, domains] = await Promise.all([
      this.getGlobalDnsRecords(env),
      this.getZones(env),
      this.getDomains(env),
    ]);
    const target = records.find((r) => r.id === recordId);
    if (!target) throw new Error('未找到该 DNS 记录');

    if (pause) {
      const dom = domains.find((d) => d.id === target.domainId);
      const matchedZone = resolveEffectiveApprovalPolicy(target.domainFullAddress, undefined, zones).matchedZone;
      const providerCtx = await this.resolveZoneProviderContext(env, matchedZone, dom);
      const revokeRes = await revokeRecordViaProvider(
        env,
        providerCtx.zone,
        target.fqdn,
        {
          type: target.recordType,
          cfRecordId: target.cfRecordId,
        },
        providerCtx.credential
      );
      if (!revokeRes.ok) {
        const errMsg = revokeRes.error || '上游 DNS 记录撤销失败，已保留 cf_record_id';
        if (env.DB) {
          await env.DB.prepare(
            "UPDATE domain_records SET is_active = 0, sync_status = 'failed', last_error = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
          )
            .bind(errMsg, recordId)
            .run();
        } else {
          const raw = getMemoryStore().records.find((r) => r.id === recordId);
          if (raw) {
            raw.isActive = false;
            raw.syncStatus = 'failed';
            raw.lastError = errMsg;
            raw.lastUpdated = new Date().toISOString();
          }
        }
        await this.logAudit(env, 'Pause DNS Record Failed', operator, 'error', `${target.fqdn} (${target.recordType}): ${errMsg}`);
        throw new Error(errMsg);
      }
      if (env.DB) {
        await env.DB.prepare(
          "UPDATE domain_records SET is_active = 0, cf_record_id = NULL, sync_status = 'paused', updated_at = CURRENT_TIMESTAMP WHERE id = ?"
        )
          .bind(recordId)
          .run();
      } else {
        const raw = getMemoryStore().records.find((r) => r.id === recordId);
        if (raw) {
          raw.isActive = false;
          raw.cfRecordId = undefined;
          raw.syncStatus = 'paused';
          raw.lastUpdated = new Date().toISOString();
        }
      }
      await this.logAudit(env, 'Pause DNS Record', operator, 'warning', `Paused ${target.fqdn} (${target.recordType})`);
    } else {
      await this.retryGlobalDnsRecord(env, recordId, operator);
    }
  },

  // --- Inquiries & Orders ---
  async getInquiries(env: CloudflareEnv, filter?: { userId?: string; email?: string }): Promise<DomainInquiry[]> {
    let list: DomainInquiry[] = [];
    if (env.DB) {
      const res = await env.DB.prepare('SELECT * FROM domain_inquiries ORDER BY created_at DESC').all<any>();
      list = (res.results || []).map((r) => ({
        id: r.id,
        domainName: r.domain_name,
        buyerId: r.buyer_id || undefined,
        buyerName: r.buyer_name,
        buyerEmail: r.buyer_email,
        offerAmount: Number(r.offer_amount || 0),
        message: r.message || '',
        status: r.status || 'pending',
        adminNote: r.admin_note || undefined,
        createdAt: r.created_at,
        updatedAt: r.updated_at || undefined,
      }));
    } else {
      list = getMemoryStore().inquiries;
    }

    if (filter?.userId || filter?.email) {
      return list.filter(
        (i) =>
          (filter.userId && i.buyerId === filter.userId) ||
          (filter.email && i.buyerEmail.toLowerCase() === filter.email.toLowerCase())
      );
    }
    return list;
  },

  async createInquiry(
    env: CloudflareEnv,
    input: { domainName: string; buyerId?: string; buyerName: string; buyerEmail: string; offerAmount: number; message: string }
  ): Promise<DomainInquiry> {
    const item: DomainInquiry = {
      id: `inq_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      domainName: input.domainName.trim().toLowerCase(),
      buyerId: input.buyerId,
      buyerName: input.buyerName.trim(),
      buyerEmail: input.buyerEmail.trim(),
      offerAmount: Number(input.offerAmount || 0),
      message: input.message.trim().slice(0, 600),
      status: 'pending',
      createdAt: new Date().toISOString(),
    };

    if (env.DB) {
      await env.DB.prepare(
        `INSERT INTO domain_inquiries (id, domain_name, buyer_id, buyer_name, buyer_email, offer_amount, message, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`
      )
        .bind(item.id, item.domainName, item.buyerId || null, item.buyerName, item.buyerEmail, item.offerAmount, item.message)
        .run();
    } else {
      getMemoryStore().inquiries.unshift(item);
    }

    await this.logAudit(env, 'Submit Brokerage Offer', item.buyerEmail, 'info', `${item.domainName} offered $${item.offerAmount}`);
    return item;
  },

  async reviewInquiry(
    env: CloudflareEnv,
    id: string,
    status: InquiryStatus,
    adminNote: string,
    operator: string
  ): Promise<DomainInquiry> {
    const list = await this.getInquiries(env);
    const inq = list.find((i) => i.id === id);
    if (!inq) throw new Error('未找到询盘记录');

    inq.status = status;
    inq.adminNote = adminNote;
    inq.updatedAt = new Date().toISOString();

    if (env.DB) {
      await env.DB.prepare(
        'UPDATE domain_inquiries SET status = ?, admin_note = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
      )
        .bind(status, adminNote, id)
        .run();
    }

    if (status === 'approved') {
      const now = new Date();
      const expires = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000);
      const ownerId = inq.buyerId || `buyer_${Date.now()}`;
      const orderId = `ord_deal_${Date.now()}`;
      const dom = await this.getDomainByIdOrAddress(env, inq.domainName);
      const domId = dom?.id || `dom_${Date.now()}`;

      if (env.DB) {
        await env.DB.prepare(
          `INSERT INTO domain_orders (id, domain_name, buyer_id, buyer_name, buyer_email, amount, currency, payment_method, order_type, status)
           VALUES (?, ?, ?, ?, ?, ?, 'USD', 'brokerage_escrow', 'brokerage_deal', 'paid')`
        )
          .bind(orderId, inq.domainName, ownerId, inq.buyerName, inq.buyerEmail, inq.offerAmount)
          .run();
        if (dom) {
          await env.DB.prepare(
            "UPDATE domains SET status = 'sold', owner_id = ?, is_marketplace_listed = 0, sale_price = ?, registered_date = ?, expiry_date = ? WHERE id = ?"
          )
            .bind(ownerId, inq.offerAmount, now.toISOString().split('T')[0], expires.toISOString().split('T')[0], dom.id)
            .run();
        }
        await env.DB.prepare(
          `INSERT INTO registrations (id, domain_id, domain_name, owner_id, registrant_name, registrant_email, initial_record_type, initial_record_value, status, expires_at, is_paid, payment_amount)
           VALUES (?, ?, ?, ?, ?, ?, 'REDIRECT', 'https://example.com', 'active', ?, 1, ?)`
        )
          .bind(`reg_deal_${Date.now()}`, domId, inq.domainName, ownerId, inq.buyerName, inq.buyerEmail, expires.toISOString(), inq.offerAmount)
          .run();
      } else {
        const mem = getMemoryStore();
        mem.orders.unshift({
          id: orderId,
          domainName: inq.domainName,
          buyerId: ownerId,
          buyerName: inq.buyerName,
          buyerEmail: inq.buyerEmail,
          amount: inq.offerAmount,
          currency: 'USD',
          paymentMethod: 'brokerage_escrow',
          orderType: 'brokerage_deal',
          status: 'paid',
          createdAt: now.toISOString(),
        });
        if (dom) {
          dom.status = 'sold';
          dom.ownerId = ownerId;
          dom.isMarketplaceListed = false;
          dom.salePrice = inq.offerAmount;
          dom.registeredDate = now.toISOString().split('T')[0];
          dom.expiryDate = expires.toISOString().split('T')[0];
        }
        mem.registrations.unshift({
          id: `reg_deal_${Date.now()}`,
          domainId: domId,
          domainName: inq.domainName,
          ownerId,
          registeredAt: now.toISOString(),
          expiresAt: expires.toISOString(),
          registrantName: inq.buyerName,
          registrantEmail: inq.buyerEmail,
          initialRecordType: 'REDIRECT',
          initialRecordValue: 'https://example.com',
          status: 'active',
          isPaid: true,
          paymentAmount: inq.offerAmount,
        });
      }
    }

    await this.logAudit(env, `Brokerage Offer ${status}`, operator, status === 'approved' ? 'success' : 'warning', `${inq.domainName} ($${inq.offerAmount})`);
    return inq;
  },

  async getOrders(env: CloudflareEnv, buyerId?: string): Promise<DomainOrder[]> {
    let list: DomainOrder[] = [];
    if (env.DB) {
      const sql = buyerId
        ? 'SELECT * FROM domain_orders WHERE buyer_id = ? ORDER BY created_at DESC'
        : 'SELECT * FROM domain_orders ORDER BY created_at DESC';
      const res = buyerId
        ? await env.DB.prepare(sql).bind(buyerId).all<any>()
        : await env.DB.prepare(sql).all<any>();
      list = (res.results || []).map((r) => ({
        id: r.id,
        domainName: r.domain_name,
        buyerId: r.buyer_id,
        buyerName: r.buyer_name,
        buyerEmail: r.buyer_email,
        amount: Number(r.amount || 0),
        currency: r.currency || 'USD',
        paymentMethod: r.payment_method || 'simulated_card',
        orderType: r.order_type || 'domain_purchase',
        status: r.status || 'paid',
        createdAt: r.created_at,
      }));
    } else {
      const mem = getMemoryStore();
      list = buyerId ? mem.orders.filter((o) => o.buyerId === buyerId) : mem.orders;
    }
    return list;
  },

  async createOrder(
    env: CloudflareEnv,
    input: Omit<DomainOrder, 'id' | 'createdAt' | 'status'>
  ): Promise<DomainOrder> {
    const order: DomainOrder = {
      ...input,
      id: `ord_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      status: 'paid',
      createdAt: new Date().toISOString(),
    };
    if (env.DB) {
      await env.DB.prepare(
        `INSERT INTO domain_orders (id, domain_name, buyer_id, buyer_name, buyer_email, amount, currency, payment_method, order_type, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'paid')`
      )
        .bind(order.id, order.domainName, order.buyerId, order.buyerName, order.buyerEmail, order.amount, order.currency, order.paymentMethod, order.orderType)
        .run();
    } else {
      getMemoryStore().orders.unshift(order);
    }
    return order;
  },

  // --- Showcase & Community ---
  async getShowcase(env: CloudflareEnv, filter?: { status?: ShowcaseStatus; ownerId?: string }): Promise<ShowcaseItem[]> {
    let list: ShowcaseItem[] = [];
    if (env.DB) {
      const res = await env.DB.prepare('SELECT * FROM showcase_items ORDER BY submitted_at DESC').all<any>();
      list = (res.results || []).map((r) => ({
        id: r.id,
        domain: r.domain,
        title: r.title,
        description: r.description || '',
        imageUrl: r.image_url || '',
        ownerId: r.owner_id,
        status: r.status || 'pending',
        submittedAt: r.submitted_at,
        tags: (() => {
          try {
            return JSON.parse(r.tags || '[]');
          } catch {
            return [];
          }
        })(),
      }));
    } else {
      list = getMemoryStore().showcase;
    }

    if (filter?.status) list = list.filter((s) => s.status === filter.status);
    if (filter?.ownerId) list = list.filter((s) => s.ownerId === filter.ownerId);
    return list;
  },

  async submitShowcase(
    env: CloudflareEnv,
    user: User,
    input: { domain: string; title: string; description: string; imageUrl?: string; tags?: string[] }
  ): Promise<ShowcaseItem> {
    const safeImg =
      input.imageUrl && (input.imageUrl.startsWith('/') || ServerValidators.isSafeHttpUrl(input.imageUrl))
        ? input.imageUrl.trim()
        : '';
    const item: ShowcaseItem = {
      id: `sc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      domain: input.domain.trim().toLowerCase(),
      title: input.title.trim().slice(0, 80),
      description: input.description.trim().slice(0, 260),
      imageUrl: safeImg,
      ownerId: user.id,
      status: 'pending',
      submittedAt: new Date().toISOString().split('T')[0],
      tags: (input.tags || []).slice(0, 4),
    };

    if (env.DB) {
      await env.DB.prepare(
        `INSERT INTO showcase_items (id, domain, title, description, image_url, owner_id, status, tags)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`
      )
        .bind(item.id, item.domain, item.title, item.description, item.imageUrl, item.ownerId, JSON.stringify(item.tags))
        .run();
    } else {
      getMemoryStore().showcase.unshift(item);
    }

    await this.logAudit(env, 'Submit Showcase', user.email || user.id, 'info', `${item.domain} - ${item.title}`);
    return item;
  },

  async moderateShowcase(env: CloudflareEnv, id: string, status: ShowcaseStatus, operator: string): Promise<void> {
    if (env.DB) {
      await env.DB.prepare('UPDATE showcase_items SET status = ? WHERE id = ?').bind(status, id).run();
    } else {
      const target = getMemoryStore().showcase.find((s) => s.id === id);
      if (target) target.status = status;
    }
    await this.logAudit(env, `Showcase ${status}`, operator, 'success', `Updated showcase ${id} -> ${status}`);
  },

  async getPosts(env: CloudflareEnv): Promise<CommunityPost[]> {
    if (env.DB) {
      const res = await env.DB.prepare('SELECT * FROM community_posts ORDER BY is_pinned DESC, created_at DESC').all<any>();
      return (res.results || []).map((r) => ({
        id: r.id,
        authorId: r.author_id,
        authorName: r.author_name,
        authorAvatar: r.author_avatar || '',
        title: r.title,
        content: r.content,
        category: r.category || 'general',
        likes: Number(r.likes || 0),
        commentCount: Number(r.comment_count || 0),
        createdAt: r.created_at,
        isPinned: Boolean(r.is_pinned),
      }));
    }
    return getMemoryStore().posts;
  },

  async createPost(
    env: CloudflareEnv,
    user: User,
    input: { title: string; content: string; category: CommunityPost['category']; isPinned?: boolean }
  ): Promise<CommunityPost> {
    const post: CommunityPost = {
      id: `post_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      authorId: user.id,
      authorName: user.name,
      authorAvatar: user.avatar || '',
      title: input.title.trim().slice(0, 120),
      content: input.content.trim().slice(0, 1500),
      category: input.category || 'general',
      likes: 0,
      commentCount: 0,
      createdAt: new Date().toISOString().split('T')[0],
      isPinned: user.role === 'admin' ? Boolean(input.isPinned) : false,
    };

    if (env.DB) {
      await env.DB.prepare(
        `INSERT INTO community_posts (id, author_id, author_name, author_avatar, title, content, category, likes, comment_count, is_pinned)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?)`
      )
        .bind(post.id, post.authorId, post.authorName, post.authorAvatar || '', post.title, post.content, post.category, post.isPinned ? 1 : 0)
        .run();
    } else {
      getMemoryStore().posts.unshift(post);
    }

    await this.logAudit(env, 'Create Community Post', user.email || user.id, 'info', post.title);
    return post;
  },

  async likePost(env: CloudflareEnv, id: string): Promise<number> {
    if (env.DB) {
      await env.DB.prepare('UPDATE community_posts SET likes = likes + 1 WHERE id = ?').bind(id).run();
      const row = await env.DB.prepare('SELECT likes FROM community_posts WHERE id = ?').bind(id).first<{ likes: number }>();
      return Number(row?.likes || 0);
    }
    const post = getMemoryStore().posts.find((p) => p.id === id);
    if (post) {
      post.likes += 1;
      return post.likes;
    }
    return 0;
  },

  async deletePost(env: CloudflareEnv, id: string, operator: string): Promise<void> {
    if (env.DB) {
      await env.DB.prepare('DELETE FROM community_posts WHERE id = ?').bind(id).run();
    } else {
      const mem = getMemoryStore();
      mem.posts = mem.posts.filter((p) => p.id !== id);
    }
    await this.logAudit(env, 'Delete Community Post', operator, 'warning', `Deleted post ${id}`);
  },

  // --- Users & Stats ---
  async getUsers(env: CloudflareEnv): Promise<User[]> {
    if (env.DB) {
      const res = await env.DB.prepare(
        'SELECT id, name, email, avatar, role, plan, username, last_active_at FROM users ORDER BY created_at DESC'
      ).all<any>();
      return (res.results || []).map((r) => ({
        id: r.id,
        name: r.name || 'User',
        email: r.email || '',
        avatar: r.avatar || '',
        role: r.role === 'admin' ? 'admin' : 'user',
        plan: (r.plan === 'pro' || r.plan === 'enterprise' ? r.plan : 'free') as UserPlan,
        username: r.username || undefined,
        lastActiveAt: r.last_active_at || undefined,
      }));
    }
    return getMemoryStore().users;
  },

  async updateUser(env: CloudflareEnv, id: string, updates: Partial<Pick<User, 'role' | 'plan'>>, operator: string): Promise<User | null> {
    if (env.DB) {
      if (updates.role) {
        await env.DB.prepare('UPDATE users SET role = ? WHERE id = ?').bind(updates.role, id).run();
      }
      if (updates.plan) {
        await env.DB.prepare('UPDATE users SET plan = ? WHERE id = ?').bind(updates.plan, id).run();
      }
      const row = await env.DB.prepare('SELECT id, name, email, avatar, role, plan, username FROM users WHERE id = ?').bind(id).first<any>();
      await this.logAudit(env, 'Update User', operator, 'info', `Updated user ${id}: ${JSON.stringify(updates)}`);
      return row
        ? {
            id: row.id,
            name: row.name,
            email: row.email,
            avatar: row.avatar,
            role: row.role === 'admin' ? 'admin' : 'user',
            plan: (row.plan === 'pro' || row.plan === 'enterprise' ? row.plan : 'free') as UserPlan,
            username: row.username || undefined,
          }
        : null;
    }

    const mem = getMemoryStore();
    const u = mem.users.find((x) => x.id === id);
    if (!u) return null;
    if (updates.role) u.role = updates.role;
    if (updates.plan) u.plan = updates.plan;
    await this.logAudit(env, 'Update User', operator, 'info', `Updated user ${u.email}: ${JSON.stringify(updates)}`);
    return u;
  },

  async getStats(env: CloudflareEnv): Promise<MarketStats> {
    const [regs, users] = await Promise.all([this.getRegistrations(env), this.getUsers(env)]);
    return {
      ...BASE_STATS,
      totalRegistered: BASE_STATS.totalRegistered + Math.max(0, regs.length - 1),
      totalUsers: BASE_STATS.totalUsers + Math.max(0, users.length - 3),
      registrationsToday: BASE_STATS.registrationsToday + Math.max(0, regs.length - 1),
    };
  },

  // =========================================================================
  // GEO & SEO Platform Value-Added Service (Points Economy, Audits, Edge Hosting, Push)
  // =========================================================================

  async _ensureGeoUserRecord(env: CloudflareEnv, user: User): Promise<User> {
    const cfg = await this.getConfig(env);
    const defaultMonthly = cfg.geoConfig.freeSignupBonus;
    if (env.DB) {
      try {
        const row = await env.DB.prepare(
          'SELECT id, name, email, avatar, role, plan, username, geo_plan, geo_credits, geo_permanent_credits, geo_last_free_claim FROM users WHERE id = ?'
        )
          .bind(user.id)
          .first<any>();
        if (row) {
          return {
            id: row.id,
            name: row.name || user.name,
            email: row.email || user.email,
            avatar: row.avatar || user.avatar,
            role: row.role === 'admin' ? 'admin' : 'user',
            plan: normalizeGeoTierId(row.plan) as UserPlan,
            username: row.username || user.username,
            geoTier: normalizeGeoTierId(row.geo_plan || resolveEffectiveGeoTier(user)),
            geoCredits: Number(row.geo_credits ?? defaultMonthly),
            geoPermanentCredits: Number(row.geo_permanent_credits ?? 0),
            geoLastFreeClaim: row.geo_last_free_claim || '',
          };
        }
        const initialTier = resolveEffectiveGeoTier(user);
        await env.DB.prepare(
          'INSERT OR IGNORE INTO users (id, name, email, username, avatar, role, plan, geo_plan, geo_credits, geo_permanent_credits, geo_last_free_claim) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
          .bind(
            user.id,
            user.name || 'User',
            user.email || `${user.id}@niux.local`,
            user.username || '',
            user.avatar || '',
            user.role === 'admin' ? 'admin' : 'user',
            normalizeGeoTierId(user.plan),
            initialTier,
            defaultMonthly,
            0,
            ''
          )
          .run();
        return {
          ...user,
          geoTier: initialTier,
          geoCredits: defaultMonthly,
          geoPermanentCredits: 0,
          geoLastFreeClaim: '',
        };
      } catch (e) {
        console.warn('D1 _ensureGeoUserRecord fallback:', e);
      }
    }

    const mem = getMemoryStore();
    let existing = mem.users.find((u) => u.id === user.id);
    if (!existing) {
      existing = {
        ...user,
        geoTier: resolveEffectiveGeoTier(user),
        geoCredits: defaultMonthly,
        geoPermanentCredits: 0,
        geoLastFreeClaim: '',
      };
      mem.users.push(existing);
    } else {
      if (typeof existing.geoCredits !== 'number') existing.geoCredits = defaultMonthly;
      if (typeof existing.geoPermanentCredits !== 'number') existing.geoPermanentCredits = 0;
      if (!existing.geoTier) existing.geoTier = resolveEffectiveGeoTier(existing);
      if (typeof existing.geoLastFreeClaim !== 'string') existing.geoLastFreeClaim = '';
    }
    return existing;
  },

  async _countHostedGeoAssets(env: CloudflareEnv, userId: string): Promise<number> {
    if (env.DB) {
      const row = await env.DB.prepare('SELECT COUNT(*) AS total FROM geo_hosted_assets WHERE owner_id = ? AND is_active = 1')
        .bind(userId).first<{ total: number }>();
      return Number(row?.total ?? 0);
    }
    return (await this.getHostedGeoAssets(env, userId)).filter((h) => h.isActive).length;
  },

  async getUserGeoWallet(env: CloudflareEnv, user: User): Promise<UserGeoWallet> {
    const [cfg, u, hostedDomainsCount] = await Promise.all([
      this.getConfig(env),
      this._ensureGeoUserRecord(env, user),
      this._countHostedGeoAssets(env, user.id),
    ]);
    return this._buildGeoWallet(cfg, u, hostedDomainsCount);
  },

  async _geoReceiptWallet(env: CloudflareEnv, cfg: SystemConfig, committed: User): Promise<UserGeoWallet> {
    // Never reread the balance after commit: it may already include a later spend.
    const count = await this._countHostedGeoAssets(env, committed.id).catch((error) => {
      console.warn('GEO receipt hosted asset count unavailable:', error);
      return 0;
    });
    return this._buildGeoWallet(cfg, committed, count);
  },

  _buildGeoWallet(cfg: SystemConfig, u: User, hostedDomainsCount: number): UserGeoWallet {
    const tier = resolveEffectiveGeoTier(u);
    const tierCfg = cfg.geoConfig.tiers[tier] || cfg.geoConfig.tiers.free;
    const monthlyPoints = Math.max(0, Number(u.geoCredits ?? 0));
    const permanentPoints = Math.max(0, Number(u.geoPermanentCredits ?? 0));
    const currentMonth = new Date().toISOString().slice(0, 7);
    const lastClaim = u.geoLastFreeClaim || '';
    const canClaimFreeThisMonth =
      lastClaim !== currentMonth && monthlyPoints < cfg.geoConfig.freeBalanceCap;

    return {
      userId: u.id,
      tier,
      monthlyPoints,
      permanentPoints,
      totalPoints: monthlyPoints + permanentPoints,
      lastFreeClaim: lastClaim,
      canClaimFreeThisMonth,
      freeMonthlyGrant: cfg.geoConfig.freeMonthlyGrant,
      freeBalanceCap: cfg.geoConfig.freeBalanceCap,
      hostedDomainsCount,
      maxHostedDomains: tierCfg.maxHostedDomains,
    };
  },

  async _appendGeoLedger(
    env: CloudflareEnv,
    entry: Omit<GeoCreditLedgerEntry, 'id' | 'createdAt'>
  ): Promise<GeoCreditLedgerEntry> {
    const full: GeoCreditLedgerEntry = {
      ...entry,
      id: `geo_led_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      createdAt: new Date().toISOString(),
    };
    if (env.DB) {
      try {
        await env.DB.prepare(
          'INSERT INTO geo_credit_ledger (id, user_id, action, delta, balance_after, bucket, domain, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
          .bind(
            full.id,
            full.userId,
            full.action,
            full.delta,
            full.balanceAfter,
            full.bucket,
            full.domain || '',
            full.detail,
            full.createdAt
          )
          .run();
        return full;
      } catch (e) {
        console.warn('D1 _appendGeoLedger warning:', e);
      }
    }
    const mem = getMemoryStore();
    mem.geoCreditLedger.unshift(full);
    if (mem.geoCreditLedger.length > 300) mem.geoCreditLedger.length = 300;
    return full;
  },

  async getGeoCreditLedger(env: CloudflareEnv, userId: string, limit = 40): Promise<GeoCreditLedgerEntry[]> {
    if (env.DB) {
      try {
        const res = await env.DB.prepare(
          'SELECT id, user_id, action, delta, balance_after, bucket, domain, detail, created_at FROM geo_credit_ledger WHERE user_id = ? ORDER BY created_at DESC LIMIT ?'
        )
          .bind(userId, limit)
          .all<any>();
        return (res.results || []).map((r) => ({
          id: r.id,
          userId: r.user_id,
          action: r.action,
          delta: Number(r.delta),
          balanceAfter: Number(r.balance_after),
          bucket: r.bucket || 'monthly',
          domain: r.domain || '',
          detail: r.detail || '',
          createdAt: r.created_at,
        }));
      } catch {
        return [];
      }
    }
    return getMemoryStore()
      .geoCreditLedger.filter((e) => e.userId === userId)
      .slice(0, limit);
  },

  async consumeGeoCredits(
    env: CloudflareEnv,
    user: User,
    actionKey: GeoActionKey,
    domain: string,
    detail: string
  ): Promise<
    | {
        ok: true;
        cost: number;
        deductedMonthly: number;
        deductedPermanent: number;
        wallet: UserGeoWallet;
        ledgerEntry: GeoCreditLedgerEntry;
      }
    | { ok: false; error: string; required: number; available: number }
  > {
    const cfg = await this.getConfig(env);
    const cost = Math.max(0, Math.floor(Number(cfg.geoConfig.actionCosts[actionKey] ?? 0)));
    const u = await this._ensureGeoUserRecord(env, user);
    const monthly = Math.max(0, Number(u.geoCredits ?? 0));
    const permanent = Math.max(0, Number(u.geoPermanentCredits ?? 0));
    const total = monthly + permanent;

    const entry = { userId: u.id, action: actionKey, domain, detail };

    if (env.DB) {
      // CAS optimistic locking update guarantees exact bucket split without concurrent bucket inversion
      const MAX_CAS_RETRIES = 5;
      let curRawMonthly = Number(u.geoCredits ?? 0);
      let curRawPermanent = Number(u.geoPermanentCredits ?? 0);
      for (let attempt = 0; attempt <= MAX_CAS_RETRIES; attempt += 1) {
        if (attempt > 0) {
          const freshRow = await env.DB.prepare(
            'SELECT geo_credits, geo_permanent_credits FROM users WHERE id = ?'
          )
            .bind(u.id)
            .first<any>();
          if (!freshRow) {
            return {
              ok: false,
              error: `积分不足：本次操作需消耗 ${cost} 积分，当前可用 0 积分。可免费领取月度积分或购入永久加油包。`,
              required: cost,
              available: 0,
            };
          }
          curRawMonthly = Number(freshRow.geo_credits ?? 0);
          curRawPermanent = Number(freshRow.geo_permanent_credits ?? 0);
        }

        const curMonthly = Math.max(0, curRawMonthly);
        const curPermanent = Math.max(0, curRawPermanent);
        const curTotal = curMonthly + curPermanent;

        if (curTotal < cost) {
          return {
            ok: false,
            error: `积分不足：本次操作需消耗 ${cost} 积分，当前可用 ${curTotal} 积分。可免费领取月度积分或购入永久加油包。`,
            required: cost,
            available: curTotal,
          };
        }

        const deductedMonthly = Math.min(curMonthly, cost);
        const deductedPermanent = cost - deductedMonthly;
        const committed = await commitGeoCredits(env.DB, entry, -deductedMonthly, -deductedPermanent, {
          monthly: curRawMonthly, permanent: curRawPermanent,
        });
        if (!committed) continue;
        const wallet = await this._geoReceiptWallet(env, cfg, { ...u, ...committed });
        return { ok: true, cost, deductedMonthly, deductedPermanent, wallet, ledgerEntry: committed.ledgerEntry };
      }
      const latest = await this._ensureGeoUserRecord(env, user);
      const latestAvailable =
        Math.max(0, Number(latest.geoCredits ?? 0)) +
        Math.max(0, Number(latest.geoPermanentCredits ?? 0));
      return {
        ok: false,
        error:
          latestAvailable < cost
            ? `积分不足：本次操作需消耗 ${cost} 积分，当前可用 ${latestAvailable} 积分。可免费领取月度积分或购入永久加油包。`
            : '积分扣减并发冲突，请稍后重试。',
        required: cost,
        available: latestAvailable,
      };
    }

    if (total < cost) {
      return {
        ok: false,
        error: `积分不足：本次操作需消耗 ${cost} 积分，当前可用 ${total} 积分。可免费领取月度积分或购入永久加油包。`,
        required: cost,
        available: total,
      };
    }
    const deductedMonthly = Math.min(monthly, cost);
    const deductedPermanent = cost - deductedMonthly;
    u.geoCredits = monthly - deductedMonthly;
    u.geoPermanentCredits = permanent - deductedPermanent;
    const ledgerEntry = await this._appendGeoLedger(env, {
      ...entry,
      delta: cost ? -cost : 0,
      balanceAfter: total - cost,
      bucket: geoBucket(deductedMonthly, deductedPermanent),
    });
    const wallet = await this._geoReceiptWallet(env, cfg, u);
    return { ok: true, cost, deductedMonthly, deductedPermanent, wallet, ledgerEntry };
  },

  async refundGeoCredits(
    env: CloudflareEnv,
    user: User,
    params: {
      deductedMonthly: number;
      deductedPermanent: number;
      domain?: string;
      detail: string;
      action?: GeoCreditLedgerEntry['action'];
    }
  ): Promise<{
    ok: true;
    refundedMonthly: number;
    refundedPermanent: number;
    totalRefunded: number;
    wallet: UserGeoWallet;
    ledgerEntry: GeoCreditLedgerEntry | null;
  }> {
    const refundedMonthly = Math.max(0, Math.floor(Number(params.deductedMonthly) || 0));
    const refundedPermanent = Math.max(0, Math.floor(Number(params.deductedPermanent) || 0));
    const totalRefunded = refundedMonthly + refundedPermanent;

    if (totalRefunded <= 0) {
      const wallet = await this.getUserGeoWallet(env, user);
      return {
        ok: true,
        refundedMonthly: 0,
        refundedPermanent: 0,
        totalRefunded: 0,
        wallet,
        ledgerEntry: null,
      };
    }

    const cfg = await this.getConfig(env);
    const u = await this._ensureGeoUserRecord(env, user);
    const entry = {
      userId: u.id,
      action: params.action || 'credit_refund' as const,
      domain: params.domain || '',
      detail: params.detail,
    };
    let ledgerEntry: GeoCreditLedgerEntry;
    let wallet: UserGeoWallet;
    if (env.DB) {
      const committed = await commitGeoCredits(env.DB, entry, refundedMonthly, refundedPermanent);
      if (!committed) throw new Error('D1 GEO refund was not confirmed');
      ledgerEntry = committed.ledgerEntry;
      wallet = await this._geoReceiptWallet(env, cfg, { ...u, ...committed });
    } else {
      u.geoCredits = Math.max(0, Number(u.geoCredits ?? 0)) + refundedMonthly;
      u.geoPermanentCredits = Math.max(0, Number(u.geoPermanentCredits ?? 0)) + refundedPermanent;
      ledgerEntry = await this._appendGeoLedger(env, {
        ...entry,
        delta: totalRefunded,
        balanceAfter: u.geoCredits + u.geoPermanentCredits,
        bucket: geoBucket(refundedMonthly, refundedPermanent),
      });
      wallet = await this._geoReceiptWallet(env, cfg, u);
    }
    return {
      ok: true,
      refundedMonthly,
      refundedPermanent,
      totalRefunded,
      wallet,
      ledgerEntry,
    };
  },

  async claimFreeMonthlyGeoCredits(
    env: CloudflareEnv,
    user: User
  ): Promise<
    | { ok: true; granted: number; wallet: UserGeoWallet; ledgerEntry: GeoCreditLedgerEntry }
    | { ok: false; error: string }
  > {
    const cfg = await this.getConfig(env);
    const u = await this._ensureGeoUserRecord(env, user);
    const currentMonth = new Date().toISOString().slice(0, 7);
    const cap = cfg.geoConfig.freeBalanceCap;
    const grantAmount = Math.max(0, cfg.geoConfig.freeMonthlyGrant);
    if (!grantAmount) return { ok: false, error: '本月暂无可领取的免费积分。' };
    const alreadyClaimed = `本月（${currentMonth}）免费积分已领取，下月 1 日将自动刷新。`;
    const capReached = `当前免费/周期积分已达上限 ${cap}，消耗后再领取可避免浪费。`;
    const detail = (points: number) => `领取 ${currentMonth} 免费 GEO/SEO 月度积分 +${points}`;

    if (env.DB) {
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const current = await env.DB.prepare(
          'SELECT geo_credits, geo_permanent_credits, geo_last_free_claim FROM users WHERE id = ?'
        ).bind(u.id).first<ClaimSnapshot>();
        if (!current) throw new Error('GEO wallet row disappeared during monthly claim');
        if ((current.geo_last_free_claim ?? '') >= currentMonth) return { ok: false, error: alreadyClaimed };
        const granted = Math.min(grantAmount, cap - Math.max(0, current.geo_credits));
        if (granted <= 0) return { ok: false, error: capReached };
        const committed = await commitGeoBalance(env.DB, {
          action: 'free_monthly_claim', userId: u.id, month: currentMonth, expected: current,
          delta: granted, detail: detail(granted),
        });
        if (!committed) continue;
        const wallet = await this._geoReceiptWallet(env, cfg, committed.user);
        return { ok: true, granted, wallet, ledgerEntry: committed.ledgerEntry };
      }
      throw new Error('Monthly GEO claim conflicted with concurrent wallet updates');
    }

    if ((u.geoLastFreeClaim ?? '') >= currentMonth) return { ok: false, error: alreadyClaimed };
    const monthly = Math.max(0, u.geoCredits ?? 0);
    const granted = Math.min(grantAmount, cap - monthly);
    if (granted <= 0) return { ok: false, error: capReached };
    u.geoCredits = monthly + granted;
    u.geoLastFreeClaim = currentMonth;
    const receipt = { ...u };
    const ledgerEntry = await this._appendGeoLedger(env, {
      userId: u.id,
      action: 'free_monthly_claim',
      delta: granted,
      balanceAfter: u.geoCredits + Math.max(0, u.geoPermanentCredits ?? 0),
      bucket: 'monthly',
      domain: '',
      detail: detail(granted),
    });
    const wallet = await this._geoReceiptWallet(env, cfg, receipt);
    return { ok: true, granted, wallet, ledgerEntry };
  },

  async upgradeGeoTier(
    env: CloudflareEnv,
    user: User,
    rawTierId: string,
    lang: Language = 'zh'
  ): Promise<{ wallet: UserGeoWallet; ledgerEntry: GeoCreditLedgerEntry; order: DomainOrder }> {
    if (!['free', 'pro', 'enterprise', 'growth', 'flagship'].includes(rawTierId.trim().toLowerCase())) {
      throw new Error('无效的会员订阅方案');
    }
    const tierId = normalizeGeoTierId(rawTierId);
    const cfg = await this.getConfig(env);
    const tierCfg = cfg.geoConfig.tiers[tierId];
    if (!tierCfg) throw new Error('无效的会员订阅方案');

    const u = await this._ensureGeoUserRecord(env, user);
    const currentGeoTier = resolveEffectiveGeoTier(u);
    const currentPlan = normalizeGeoTierId(u.plan);
    if (tierId === currentGeoTier) {
      throw new Error(tierId === 'free'
        ? '当前已是免费基础版，无需重复切换；月度免费积分请通过「领取免费积分」获取。'
        : '当前已处于该订阅档位，无需重复切换。');
    }

    // Switching to 'free' must NEVER grant points (free points only come from monthly atomic claim)
    const grant = tierId === 'free' ? 0 : Math.max(0, Math.floor(Number(tierCfg.monthlyPointsGrant) || 0));
    const localized = resolveLocalizedPrice(tierCfg, lang);
    const order: DomainOrder = {
      id: `ord_geo_${crypto.randomUUID()}`,
      domainName: `Membership · ${lang === 'zh' ? tierCfg.nameZh : tierCfg.nameEn}`,
      buyerId: u.id,
      buyerName: u.name,
      buyerEmail: u.email,
      amount: localized.amount,
      currency: localized.currency,
      paymentMethod: localized.amount === 0 ? 'free_tier' : 'simulated_card',
      orderType: 'geo_subscription',
      status: 'paid',
      createdAt: new Date().toISOString(),
    };
    const detail = grant > 0
      ? `开通/切换「${tierCfg.nameZh}」，同步生效域名配额并发放月度积分 +${grant}（${localized.formatted}/月）`
      : `切换至「${tierCfg.nameZh}」，同步生效域名配额（不额外发放积分）`;
    let receipt: User;
    let ledgerEntry: GeoCreditLedgerEntry;
    if (env.DB) {
      const committed = await commitGeoBalance(env.DB, {
        action: 'tier_upgrade', userId: u.id, order, delta: grant, detail,
        tier: tierId, fromTier: currentGeoTier, fromPlan: currentPlan,
      });
      if (!committed) throw new Error('订阅档位已变更，请刷新后确认。');
      receipt = committed.user;
      ledgerEntry = committed.ledgerEntry;
    } else {
      u.geoTier = tierId;
      u.plan = tierId;
      u.geoCredits = Math.max(0, u.geoCredits ?? 0) + grant;
      receipt = { ...u };
      getMemoryStore().orders.unshift(order);
      ledgerEntry = await this._appendGeoLedger(env, {
        userId: u.id, action: 'tier_upgrade', delta: grant, bucket: 'monthly', domain: '', detail,
        balanceAfter: u.geoCredits + Math.max(0, u.geoPermanentCredits ?? 0),
      });
    }
    await this.logAudit(env, 'Membership Tier Upgrade', u.email || u.id, 'success', `Switched to ${tierId} (+${grant} pts, ${localized.formatted} ${localized.currency})`);
    const wallet = await this._geoReceiptWallet(env, cfg, receipt);
    return { wallet, ledgerEntry, order };
  },

  async purchaseGeoCreditPack(
    env: CloudflareEnv,
    user: User,
    packId: string,
    lang: Language = 'zh'
  ): Promise<{ wallet: UserGeoWallet; ledgerEntry: GeoCreditLedgerEntry; order: DomainOrder }> {
    const cfg = await this.getConfig(env);
    const pack = cfg.geoConfig.creditPacks.find((p) => p.id === packId);
    if (!pack) throw new Error('无效的积分加油包');

    const u = await this._ensureGeoUserRecord(env, user);
    const points = Math.max(0, Math.floor(Number(pack.points) || 0));
    if (!points) throw new Error('积分加油包积分数量无效。');
    const localized = resolveLocalizedPrice(pack, lang);

    const order: DomainOrder = {
      id: `ord_pack_${crypto.randomUUID()}`,
      domainName: `GEO Credits · ${lang === 'zh' ? pack.nameZh : pack.nameEn} (${points} pts)`,
      buyerId: u.id,
      buyerName: u.name,
      buyerEmail: u.email,
      amount: localized.amount,
      currency: localized.currency,
      paymentMethod: 'simulated_card',
      orderType: 'geo_credits',
      status: 'paid',
      createdAt: new Date().toISOString(),
    };
    const detail = `购入「${pack.nameZh}」+${points} 永久积分（${localized.formatted} ${localized.currency}）`;
    let receipt: User;
    let ledgerEntry: GeoCreditLedgerEntry;
    if (env.DB) {
      const committed = await commitGeoBalance(env.DB, {
        action: 'pack_purchase', userId: u.id, delta: points, order, detail,
      });
      if (!committed) throw new Error('积分包订单未写入，请核对账户状态。');
      receipt = committed.user;
      ledgerEntry = committed.ledgerEntry;
    } else {
      u.geoPermanentCredits = Math.max(0, u.geoPermanentCredits ?? 0) + points;
      receipt = { ...u };
      getMemoryStore().orders.unshift(order);
      ledgerEntry = await this._appendGeoLedger(env, {
        userId: u.id, action: 'pack_purchase', delta: points, bucket: 'permanent', domain: '', detail,
        balanceAfter: Math.max(0, u.geoCredits ?? 0) + u.geoPermanentCredits,
      });
    }
    await this.logAudit(env, 'GEO Credit Pack Purchase', u.email || u.id, 'success', `${pack.id}: +${points} permanent pts (${localized.formatted} ${localized.currency})`);
    const wallet = await this._geoReceiptWallet(env, cfg, receipt);
    return { wallet, ledgerEntry, order };
  },

  async saveGeoAudit(env: CloudflareEnv, snapshot: GeoAuditSnapshot): Promise<GeoAuditSnapshot> {
    if (env.DB) {
      const result = await env.DB.prepare(
        'INSERT INTO geo_audits (id, owner_id, domain, target_url, is_owned_niux, mode, overall_score, geo_score, seo_score, grade, payload_json, credits_spent, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      )
        .bind(
          snapshot.id,
          snapshot.ownerId,
          snapshot.domain,
          snapshot.targetUrl,
          snapshot.isOwnedNiuxDomain ? 1 : 0,
          snapshot.mode,
          snapshot.overallScore,
          snapshot.geoScore,
          snapshot.seoScore,
          snapshot.grade,
          JSON.stringify(snapshot),
          snapshot.creditsSpent,
          snapshot.createdAt
        )
        .run();
      if (!result.success || result.meta?.changes !== 1) {
        throw new Error('D1 GEO audit write was not confirmed');
      }
      return snapshot;
    }
    const mem = getMemoryStore();
    mem.geoAudits.unshift(snapshot);
    if (mem.geoAudits.length > 200) mem.geoAudits.length = 200;
    return snapshot;
  },

  async getGeoAudits(
    env: CloudflareEnv,
    filters?: {
      ownerId?: string;
      domain?: string;
      mode?: GeoAuditSnapshot['mode'];
      createdAfter?: string;
      strict?: boolean;
      limit?: number;
    }
  ): Promise<GeoAuditSnapshot[]> {
    const limit = filters?.limit || 60;
    if (env.DB) {
      try {
        let sql = 'SELECT payload_json FROM geo_audits';
        const clauses: string[] = [];
        const binds: unknown[] = [];
        if (filters?.ownerId) {
          clauses.push('owner_id = ?');
          binds.push(filters.ownerId);
        }
        if (filters?.domain) {
          clauses.push('domain = ?');
          binds.push(filters.domain.toLowerCase());
        }
        if (filters?.mode) {
          clauses.push('mode = ?');
          binds.push(filters.mode);
        }
        if (filters?.createdAfter) {
          clauses.push('created_at >= ?');
          binds.push(filters.createdAfter);
        }
        if (clauses.length > 0) sql += ` WHERE ${clauses.join(' AND ')}`;
        sql += ' ORDER BY created_at DESC LIMIT ?';
        binds.push(limit);

        const res = await env.DB.prepare(sql).bind(...binds).all<{ payload_json: string }>();
        return (res.results || [])
          .map((r) => {
            try {
              return JSON.parse(r.payload_json) as GeoAuditSnapshot;
            } catch {
              return null;
            }
          })
          .filter((x): x is GeoAuditSnapshot => Boolean(x));
      } catch {
        if (filters?.strict) throw new Error('GEO audit history unavailable');
        return [];
      }
    }

    let list = getMemoryStore().geoAudits;
    if (filters?.ownerId) list = list.filter((a) => a.ownerId === filters.ownerId);
    if (filters?.domain) {
      const target = filters.domain.toLowerCase();
      list = list.filter((a) => a.domain.toLowerCase() === target);
    }
    if (filters?.mode) list = list.filter((a) => a.mode === filters.mode);
    if (filters?.createdAfter) list = list.filter((a) => a.createdAt >= filters.createdAfter!);
    return list.slice(0, limit);
  },

  async saveGeoCitationCheck(
    env: CloudflareEnv,
    record: GeoCitationCheckRecord
  ): Promise<GeoCitationCheckRecord> {
    const [saved] = await this.saveGeoCitationChecks(env, [record]);
    return saved;
  },

  async saveGeoCitationChecks(
    env: CloudflareEnv,
    records: GeoCitationCheckRecord[]
  ): Promise<GeoCitationCheckRecord[]> {
    if (!records.length || records.length > 3) throw new Error('Expected 1–3 visibility results');
    const rows = records.map((record): GeoCitationCheckRecord => ({
      ...record,
      id: record.id || `geo_cit_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      domain: (record.domain || '').trim().toLowerCase(),
      brandName: (record.brandName || '').trim(),
      queryText: (record.queryText || '').trim(),
      promptType: record.promptType === 'branded_control' ? 'branded_control' : 'neutral_category',
      modelUsed: (record.modelUsed || '').trim(),
      mentioned: Boolean(record.mentioned),
      mentionRank:
        typeof record.mentionRank === 'number' && Number.isFinite(record.mentionRank)
          ? Math.max(1, Math.floor(record.mentionRank))
          : null,
      domainCited: Boolean(record.domainCited),
      citedUrls: Array.isArray(record.citedUrls) ? record.citedUrls : [],
      competitorDomains: Array.isArray(record.competitorDomains) ? record.competitorDomains : [],
      answerExcerpt: String(record.answerExcerpt || ''),
      creditsSpent: Math.max(0, Math.floor(Number(record.creditsSpent) || 0)),
      latencyMs: Math.max(0, Math.floor(Number(record.latencyMs) || 0)),
      createdAt: record.createdAt || new Date().toISOString(),
    }));

    if (env.DB) {
      // One insert per run: no partial history if any of the up to three rows fails.
      const values = rows.map((normalized) => [
        normalized.id,
        normalized.ownerId,
        normalized.domain,
        normalized.brandName,
        normalized.queryText,
        normalized.promptType,
        normalized.modelUsed,
        normalized.mentioned ? 1 : 0,
        normalized.mentionRank,
        normalized.domainCited ? 1 : 0,
        JSON.stringify(normalized.citedUrls),
        JSON.stringify(normalized.competitorDomains),
        normalized.answerExcerpt,
        normalized.creditsSpent,
        normalized.latencyMs,
        normalized.createdAt
      ]);
      const placeholders = values.map(row => `(${row.map(() => '?').join(',')})`).join(',');
      const result = await env.DB.prepare(
        `INSERT INTO geo_citation_checks (
          id, owner_id, domain, brand_name, query_text, prompt_type, model_used,
          mentioned, mention_rank, domain_cited, cited_urls_json, competitor_domains_json,
          answer_excerpt, credits_spent, latency_ms, created_at
        ) VALUES ${placeholders}`
      ).bind(...values.flat()).run();
      if (!result.success) throw new Error('GEO citation history write failed');
    } else {
      const mem = getMemoryStore();
      mem.geoCitationChecks.unshift(...rows);
      if (mem.geoCitationChecks.length > 300) mem.geoCitationChecks.length = 300;
    }
    return rows;
  },

  async getGeoCitationChecks(
    env: CloudflareEnv,
    filters?: {
      ownerId?: string;
      domain?: string;
      promptType?: GeoCitationPromptType;
      createdAfter?: string;
      strict?: boolean;
      limit?: number;
    }
  ): Promise<GeoCitationCheckRecord[]> {
    const limit = Math.min(Math.max(1, Math.floor(Number(filters?.limit) || 30)), 200);
    if (env.DB) {
      try {
        let sql = `SELECT
          id, owner_id, domain, brand_name, query_text, prompt_type, model_used,
          mentioned, mention_rank, domain_cited, cited_urls_json, competitor_domains_json,
          answer_excerpt, credits_spent, latency_ms, created_at
          FROM geo_citation_checks`;
        const clauses: string[] = [];
        const binds: unknown[] = [];
        if (filters?.ownerId) {
          clauses.push('owner_id = ?');
          binds.push(filters.ownerId);
        }
        if (filters?.domain) {
          clauses.push('domain = ?');
          binds.push(filters.domain.trim().toLowerCase());
        }
        if (filters?.promptType) {
          clauses.push('prompt_type = ?');
          binds.push(filters.promptType);
        }
        if (filters?.createdAfter) {
          clauses.push('created_at >= ?');
          binds.push(filters.createdAfter);
        }
        if (clauses.length > 0) sql += ` WHERE ${clauses.join(' AND ')}`;
        sql += ' ORDER BY created_at DESC LIMIT ?';
        binds.push(limit);

        const res = await env.DB.prepare(sql).bind(...binds).all<any>();
        return (res.results || []).map((r) => {
          let citedUrls: GeoCitationUrlItem[] = [];
          try {
            const parsed = JSON.parse(r.cited_urls_json || '[]');
            if (Array.isArray(parsed)) citedUrls = parsed;
          } catch {
            citedUrls = [];
          }
          let competitorDomains: GeoCitationCompetitorItem[] = [];
          try {
            const parsed = JSON.parse(r.competitor_domains_json || '[]');
            if (Array.isArray(parsed)) competitorDomains = parsed;
          } catch {
            competitorDomains = [];
          }
          const promptType: GeoCitationPromptType =
            r.prompt_type === 'branded_control' ? 'branded_control' : 'neutral_category';
          return {
            id: String(r.id),
            ownerId: String(r.owner_id),
            domain: String(r.domain || ''),
            brandName: String(r.brand_name || ''),
            queryText: String(r.query_text || ''),
            promptType,
            modelUsed: String(r.model_used || ''),
            mentioned: Boolean(r.mentioned),
            mentionRank:
              r.mention_rank === null || r.mention_rank === undefined
                ? null
                : Number.isFinite(Number(r.mention_rank))
                  ? Number(r.mention_rank)
                  : null,
            domainCited: Boolean(r.domain_cited),
            citedUrls,
            competitorDomains,
            answerExcerpt: String(r.answer_excerpt || ''),
            creditsSpent: Number(r.credits_spent ?? 0),
            latencyMs: Number(r.latency_ms ?? 0),
            createdAt: String(r.created_at || ''),
          };
        });
      } catch (e) {
        if (filters?.strict) throw new Error('GEO citation history unavailable');
        console.warn('D1 getGeoCitationChecks warning (table may not be migrated yet):', e);
        return [];
      }
    }

    let list = getMemoryStore().geoCitationChecks;
    if (filters?.ownerId) list = list.filter((c) => c.ownerId === filters.ownerId);
    if (filters?.domain) {
      const target = filters.domain.trim().toLowerCase();
      list = list.filter((c) => c.domain.toLowerCase() === target);
    }
    if (filters?.promptType) list = list.filter((c) => c.promptType === filters.promptType);
    if (filters?.createdAfter) list = list.filter((c) => c.createdAt >= filters.createdAfter!);
    return list.slice(0, limit);
  },

  async getPublishTarget(env: CloudflareEnv, domain: string, ownerId: string) {
    if (env.DB) return readPublishTarget(env.DB, domain, ownerId);
    return this._memoryPublishTarget(domain, ownerId);
  },

  _memoryPublishTarget(domain: string, ownerId: string) {
    const mem = getMemoryStore();
    const owned = mem.domains.find(d => d.fullAddress === domain && d.status === 'sold' &&
      d.ownerId === ownerId && !d.allowRegistration && (!d.expiryDate || d.expiryDate >= new Date().toISOString().slice(0, 10)));
    if (!owned) return null;
    const reg = mem.registrations.find(r => r.domainName === domain && (!r.domainId || r.domainId === owned.id) &&
      r.ownerId === ownerId && r.status === 'active' && Date.parse(r.expiresAt) > Date.now());
    return reg ? { description: owned.description, registrationId: reg.id } : null;
  },

  async getPublishReceipt(env: CloudflareEnv, operation: PublishInput['operation']) {
    if (env.DB) return readPublishReceipt(env.DB, operation);
    const mem = getMemoryStore();
    const entry = mem.geoCreditLedger.find(e => e.id === operation.id);
    if (!entry) return null;
    const current = mem.geoHostedAssets.find(a => a.domain === entry.domain && a.ownerId === entry.userId);
    return { ...entry, matches: Number(mem.auditLogs.some(a => a.id === `${operation.auditId}:${current?.version}`)) };
  },

  async publishGeoAsset(env: CloudflareEnv, input: PublishInput) {
    const { config, user, domain, operation, previous, registrationId } = input;
    if (env.DB) {
      const result = await commitGeoPublish(env.DB, input);
      if (!result) return null;
      return { asset: result.asset, ledgerEntry: result.ledgerEntry,
        wallet: this._buildGeoWallet(config, result.user, result.count) };
    }
    // Preview has no DB. Keep validation and mutations synchronous so concurrent
    // requests cannot interleave between the balance and hosting updates.
    const mem = getMemoryStore();
    const owner = mem.users.find(u => u.id === user.id);
    const old = mem.geoHostedAssets.find(a => a.domain === domain);
    if (!owner || this._memoryPublishTarget(domain, user.id)?.registrationId !== registrationId ||
        old?.id !== previous?.id || old?.version !== previous?.version || old?.isActive !== previous?.isActive ||
        mem.geoCreditLedger.some(e => e.id === operation.id)) return null;
    const count = mem.geoHostedAssets.filter(a => a.ownerId === user.id && a.isActive).length;
    const wallet = this._buildGeoWallet(config, owner, count);
    const limit = wallet.maxHostedDomains === 0 && wallet.permanentPoints > 0 ? 1 : wallet.maxHostedDomains;
    const needsSlot = !old?.isActive || old.ownerId !== user.id;
    const cost = config.geoConfig.actionCosts.edgePublish;
    if (wallet.totalPoints < cost || (needsSlot && limit !== -1 && count >= limit)) return null;
    const now = new Date().toISOString();
    const asset: GeoHostedAsset = { ...input.asset, id: old?.id ?? `geo_asset_${crypto.randomUUID()}`,
      version: (old?.version ?? 0) + 1, publishedAt: old?.publishedAt ?? now, updatedAt: now };
    const monthly = Math.min(wallet.monthlyPoints, cost);
    const ledgerEntry: GeoCreditLedgerEntry = { id: operation.id, userId: user.id, action: 'edgePublish',
      delta: -cost, balanceAfter: wallet.totalPoints - cost, bucket: geoBucket(monthly, cost - monthly),
      domain, detail: `发布站内边缘托管资产 (${domain})`, createdAt: now };
    owner.geoCredits = wallet.monthlyPoints - monthly;
    owner.geoPermanentCredits = wallet.permanentPoints - (cost - monthly);
    if (old) mem.geoHostedAssets[mem.geoHostedAssets.indexOf(old)] = asset;
    else mem.geoHostedAssets.unshift(asset);
    mem.geoCreditLedger.unshift(ledgerEntry);
    mem.auditLogs.unshift({ id: `${operation.auditId}:${asset.version}`, timestamp: now, action: 'GEO Edge Publish',
      operator: user.email || user.id, status: 'success', details: `Published hosted GEO assets v${asset.version} for ${domain}` });
    return { asset, ledgerEntry, wallet: this._buildGeoWallet(config, owner, count + Number(needsSlot)) };
  },

  async saveHostedGeoAsset(
    env: CloudflareEnv,
    input: Omit<GeoHostedAsset, 'id' | 'version' | 'publishedAt' | 'updatedAt'>
  ): Promise<GeoHostedAsset> {
    const domain = input.domain.trim().toLowerCase();
    const now = new Date().toISOString();
    const asset: GeoHostedAsset = {
      ...input,
      id: `geo_asset_${crypto.randomUUID()}`,
      domain,
      version: 1,
      publishedAt: now,
      updatedAt: now,
    };

    if (env.DB) {
      const { tiers } = (await this.getConfig(env)).geoConfig;
      // The quota predicate and the UPSERT share one SQLite write statement.
      // Only an active row belonging to this owner can reuse an existing slot.
      const result = await env.DB.prepare(
        `INSERT INTO geo_hosted_assets (id, domain, owner_id, llms_txt, llms_full_txt, robots_txt, schema_json_ld, sitemap_xml, indexnow_key, crawler_policy_json, is_active, version, published_at, updated_at)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
         WHERE ? = 0 OR EXISTS (
           SELECT 1 FROM geo_hosted_assets WHERE domain = ? AND owner_id = ? AND is_active = 1
         ) OR EXISTS (
           SELECT 1 FROM (
             SELECT id, CASE
               WHEN geo_plan IN ('enterprise', 'flagship') THEN ?
               WHEN geo_plan IN ('pro', 'growth') THEN ?
               ELSE ?
             END AS cap FROM users WHERE id = ?
           ) AS owner
           WHERE cap = -1 OR (
             SELECT COUNT(*) FROM geo_hosted_assets WHERE owner_id = owner.id AND is_active = 1
           ) < cap
         )
         ON CONFLICT(domain) DO UPDATE SET
           owner_id = excluded.owner_id,
           llms_txt = excluded.llms_txt,
           llms_full_txt = excluded.llms_full_txt,
           robots_txt = excluded.robots_txt,
           schema_json_ld = excluded.schema_json_ld,
           sitemap_xml = excluded.sitemap_xml,
           indexnow_key = excluded.indexnow_key,
           crawler_policy_json = excluded.crawler_policy_json,
           is_active = excluded.is_active,
           version = geo_hosted_assets.version + 1,
           updated_at = excluded.updated_at
         RETURNING id, version, published_at`
      )
        .bind(
          asset.id,
          asset.domain,
          asset.ownerId,
          asset.llmsTxt,
          asset.llmsFullTxt,
          asset.robotsTxt,
          asset.schemaJsonLd,
          asset.sitemapXml,
          asset.indexNowKey,
          JSON.stringify(asset.crawlerPolicy || {}),
          asset.isActive ? 1 : 0,
          asset.version,
          asset.publishedAt,
          asset.updatedAt,
          asset.isActive ? 1 : 0,
          domain,
          asset.ownerId,
          hostingSlotCap(tiers.enterprise.maxHostedDomains),
          hostingSlotCap(tiers.pro.maxHostedDomains),
          hostingSlotCap(tiers.free.maxHostedDomains),
          asset.ownerId
        )
        .all<{ id: string; version: number; published_at: string }>();
      if (!result.success) throw new Error(result.error || 'D1 GEO hosting write failed');
      if (result.results.length === 0) throw new GeoHostingLimitError();
      const row = result.results[0];
      return { ...asset, id: row.id, version: row.version, publishedAt: row.published_at };
    }

    const mem = getMemoryStore();
    const idx = mem.geoHostedAssets.findIndex((a) => a.domain.toLowerCase() === domain);
    const existing = mem.geoHostedAssets[idx];
    if (asset.isActive && !(existing?.isActive && existing.ownerId === asset.ownerId)) {
      const owner = mem.users.find((u) => u.id === asset.ownerId);
      if (!owner) throw new GeoHostingLimitError();
      const cap = hostingSlotCap(mem.config.geoConfig.tiers[resolveEffectiveGeoTier(owner)].maxHostedDomains);
      if (cap !== -1 && mem.geoHostedAssets.filter((a) => a.ownerId === asset.ownerId && a.isActive).length >= cap) {
        throw new GeoHostingLimitError();
      }
    }
    if (existing) {
      asset.id = existing.id;
      asset.version = existing.version + 1;
      asset.publishedAt = existing.publishedAt;
      mem.geoHostedAssets[idx] = asset;
    } else {
      mem.geoHostedAssets.unshift(asset);
    }
    return asset;
  },

  async getHostedGeoAssets(env: CloudflareEnv, ownerId?: string): Promise<GeoHostedAsset[]> {
    if (env.DB) {
      try {
        const res = ownerId
          ? await env.DB.prepare('SELECT * FROM geo_hosted_assets WHERE owner_id = ? ORDER BY updated_at DESC')
              .bind(ownerId)
              .all<any>()
          : await env.DB.prepare('SELECT * FROM geo_hosted_assets ORDER BY updated_at DESC').all<any>();
        return (res.results || []).map((r) => ({
          id: r.id,
          domain: r.domain,
          ownerId: r.owner_id,
          llmsTxt: r.llms_txt || '',
          llmsFullTxt: r.llms_full_txt || '',
          robotsTxt: r.robots_txt || '',
          schemaJsonLd: r.schema_json_ld || '',
          sitemapXml: r.sitemap_xml || '',
          indexNowKey: r.indexnow_key || '',
          crawlerPolicy: (() => {
            try {
              return JSON.parse(r.crawler_policy_json || '{}');
            } catch {
              return {};
            }
          })(),
          isActive: Boolean(r.is_active),
          version: Number(r.version || 1),
          publishedAt: r.published_at,
          updatedAt: r.updated_at,
        }));
      } catch {
        return [];
      }
    }
    const list = getMemoryStore().geoHostedAssets;
    return ownerId ? list.filter((a) => a.ownerId === ownerId) : list;
  },

  async getActiveHostedGeoSchema(
    env: CloudflareEnv,
    domain: string
  ): Promise<Pick<GeoHostedAsset, 'schemaJsonLd' | 'version'> | null> {
    if (env.DB) {
      return env.DB.prepare(
        'SELECT schema_json_ld AS schemaJsonLd, version FROM geo_hosted_assets WHERE domain = ? AND is_active = 1 LIMIT 1'
      ).bind(domain).first<{ schemaJsonLd: string; version: number }>();
    }
    const hosted = await this.getHostedGeoAssetByDomain(env, domain);
    return hosted?.isActive ? hosted : null;
  },

  async getHostedGeoAssetByDomain(env: CloudflareEnv, domain: string): Promise<GeoHostedAsset | null> {
    const clean = (domain || '').trim().toLowerCase();
    if (!clean) return null;
    if (env.DB) {
      // A partial publish treats null as a new asset. Never mask a failed read.
      const r = await env.DB.prepare('SELECT * FROM geo_hosted_assets WHERE domain = ? LIMIT 1')
        .bind(clean)
        .first<any>();
      if (r === null) return null;
      return {
        id: r.id,
        domain: r.domain,
        ownerId: r.owner_id,
        llmsTxt: r.llms_txt || '',
        llmsFullTxt: r.llms_full_txt || '',
        robotsTxt: r.robots_txt || '',
        schemaJsonLd: r.schema_json_ld || '',
        sitemapXml: r.sitemap_xml || '',
        indexNowKey: r.indexnow_key || '',
        crawlerPolicy: JSON.parse(r.crawler_policy_json || '{}'),
        isActive: Boolean(r.is_active),
        version: Number(r.version || 1),
        publishedAt: r.published_at,
        updatedAt: r.updated_at,
      };
    }
    return getMemoryStore().geoHostedAssets.find((a) => a.domain.toLowerCase() === clean) || null;
  },

  async deactivateHostedGeoAsset(env: CloudflareEnv, domain: string): Promise<void> {
    const clean = (domain || '').trim().toLowerCase();
    if (!clean) return;
    if (env.DB) {
      const result = await deactivateHostedAssetStatement(env.DB, clean).run();
      if (!result.success) throw new Error(result.error || 'D1 hosted asset deactivation failed');
      return;
    }
    const now = new Date().toISOString();
    const mem = getMemoryStore();
    for (const asset of mem.geoHostedAssets) {
      if (asset.domain.toLowerCase() === clean && asset.isActive) {
        asset.isActive = false;
        asset.updatedAt = now;
      }
    }
  },

  async saveGeoPushLog(env: CloudflareEnv, log: GeoPushLog): Promise<GeoPushLog> {
    if (env.DB) {
      try {
        await env.DB.prepare(
          'INSERT INTO geo_push_logs (id, owner_id, domain, channel, urls_count, urls_json, http_status, latency_ms, status, response_snippet, credits_spent, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
          .bind(
            log.id,
            log.ownerId,
            log.domain,
            log.channel,
            log.urlsCount,
            JSON.stringify(log.urls || []),
            log.httpStatus,
            log.latencyMs,
            log.status,
            log.responseSnippet,
            log.creditsSpent,
            log.createdAt
          )
          .run();
        return log;
      } catch (e) {
        console.warn('D1 saveGeoPushLog warning:', e);
      }
    }
    const mem = getMemoryStore();
    mem.geoPushLogs.unshift(log);
    if (mem.geoPushLogs.length > 200) mem.geoPushLogs.length = 200;
    return log;
  },

  async getGeoPushLogs(env: CloudflareEnv, ownerId?: string, limit = 40): Promise<GeoPushLog[]> {
    if (env.DB) {
      try {
        const res = ownerId
          ? await env.DB.prepare('SELECT * FROM geo_push_logs WHERE owner_id = ? ORDER BY created_at DESC LIMIT ?')
              .bind(ownerId, limit)
              .all<any>()
          : await env.DB.prepare('SELECT * FROM geo_push_logs ORDER BY created_at DESC LIMIT ?')
              .bind(limit)
              .all<any>();
        return (res.results || []).map((r) => ({
          id: r.id,
          ownerId: r.owner_id,
          domain: r.domain,
          channel: r.channel === 'baidu' ? 'baidu' : 'indexnow',
          urlsCount: Number(r.urls_count || 0),
          urls: (() => {
            try {
              return JSON.parse(r.urls_json || '[]');
            } catch {
              return [];
            }
          })(),
          httpStatus: Number(r.http_status || 0),
          latencyMs: Number(r.latency_ms || 0),
          status: r.status || 'delivered',
          responseSnippet: r.response_snippet || '',
          creditsSpent: Number(r.credits_spent || 0),
          createdAt: r.created_at,
        }));
      } catch {
        return [];
      }
    }
    const list = getMemoryStore().geoPushLogs;
    return (ownerId ? list.filter((l) => l.ownerId === ownerId) : list).slice(0, limit);
  },

  async getGeoProjects(env: CloudflareEnv, ownerId: string): Promise<GeoProject[]> {
    if (!ownerId) return [];
    if (env.DB) {
      try {
        const res = await env.DB.prepare(
          'SELECT id, owner_id, domain, target_url, label, created_at, updated_at FROM geo_projects WHERE owner_id = ? ORDER BY updated_at DESC'
        )
          .bind(ownerId)
          .all<any>();
        return (res.results || []).map((r) => ({
          id: r.id,
          ownerId: r.owner_id,
          domain: String(r.domain || '').toLowerCase(),
          targetUrl: r.target_url || `https://${r.domain}`,
          label: r.label || '',
          createdAt: r.created_at,
          updatedAt: r.updated_at || r.created_at,
        }));
      } catch {
        return [];
      }
    }
    const mem = getMemoryStore();
    if (!Array.isArray(mem.geoProjects)) mem.geoProjects = [];
    return mem.geoProjects
      .filter((p) => p.ownerId === ownerId)
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  },

  async upsertGeoProject(
    env: CloudflareEnv,
    ownerId: string,
    input: { domain: string; targetUrl: string; label?: string }
  ): Promise<GeoProject> {
    const cleanDomain = (input.domain || '').trim().toLowerCase();
    const cleanUrl = (input.targetUrl || `https://${cleanDomain}`).trim();
    const cleanLabel = (input.label || '').trim().slice(0, 60);
    const now = new Date().toISOString();

    if (env.DB) {
      const existing = await env.DB.prepare(
        'SELECT id, created_at, label FROM geo_projects WHERE owner_id = ? AND domain = ?'
      )
        .bind(ownerId, cleanDomain)
        .first<any>();
      if (existing) {
        const nextLabel = cleanLabel || existing.label || '';
        await env.DB.prepare(
          'UPDATE geo_projects SET target_url = ?, label = ?, updated_at = ? WHERE id = ?'
        )
          .bind(cleanUrl, nextLabel, now, existing.id)
          .run();
        return {
          id: existing.id,
          ownerId,
          domain: cleanDomain,
          targetUrl: cleanUrl,
          label: nextLabel,
          createdAt: existing.created_at,
          updatedAt: now,
        };
      }
      const id = `geo_prj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await env.DB.prepare(
        'INSERT INTO geo_projects (id, owner_id, domain, target_url, label, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
        .bind(id, ownerId, cleanDomain, cleanUrl, cleanLabel, now, now)
        .run();
      return { id, ownerId, domain: cleanDomain, targetUrl: cleanUrl, label: cleanLabel, createdAt: now, updatedAt: now };
    }

    const mem = getMemoryStore();
    if (!Array.isArray(mem.geoProjects)) mem.geoProjects = [];
    const existing = mem.geoProjects.find((p) => p.ownerId === ownerId && p.domain === cleanDomain);
    if (existing) {
      existing.targetUrl = cleanUrl;
      if (cleanLabel) existing.label = cleanLabel;
      existing.updatedAt = now;
      return existing;
    }
    const created: GeoProject = {
      id: `geo_prj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      ownerId,
      domain: cleanDomain,
      targetUrl: cleanUrl,
      label: cleanLabel,
      createdAt: now,
      updatedAt: now,
    };
    mem.geoProjects.unshift(created);
    return created;
  },

  async deleteGeoProject(env: CloudflareEnv, ownerId: string, domainOrId: string): Promise<boolean> {
    const key = (domainOrId || '').trim().toLowerCase();
    if (!key) return false;
    if (env.DB) {
      const res = await env.DB.prepare(
        'DELETE FROM geo_projects WHERE owner_id = ? AND (LOWER(domain) = ? OR LOWER(id) = ?)'
      )
        .bind(ownerId, key, key)
        .run();
      return Number(res.meta?.changes || 0) > 0;
    }
    const mem = getMemoryStore();
    if (!Array.isArray(mem.geoProjects)) mem.geoProjects = [];
    const before = mem.geoProjects.length;
    mem.geoProjects = mem.geoProjects.filter(
      (p) => !(p.ownerId === ownerId && (p.domain.toLowerCase() === key || p.id.toLowerCase() === key))
    );
    return mem.geoProjects.length < before;
  },

  async getAllGeoCreditLedger(env: CloudflareEnv, limit = 120): Promise<GeoCreditLedgerEntry[]> {
    if (env.DB) {
      try {
        const res = await env.DB.prepare(
          'SELECT id, user_id, action, delta, balance_after, bucket, domain, detail, created_at FROM geo_credit_ledger ORDER BY created_at DESC LIMIT ?'
        )
          .bind(limit)
          .all<any>();
        return (res.results || []).map((r) => ({
          id: r.id,
          userId: r.user_id,
          action: r.action,
          delta: Number(r.delta),
          balanceAfter: Number(r.balance_after),
          bucket: r.bucket || 'monthly',
          domain: r.domain || '',
          detail: r.detail || '',
          createdAt: r.created_at,
        }));
      } catch {
        return [];
      }
    }
    return getMemoryStore().geoCreditLedger.slice(0, limit);
  },

  async adminAdjustGeoCredits(
    env: CloudflareEnv,
    operator: string,
    input: {
      userId: string;
      bucket: 'monthly' | 'permanent';
      delta: number;
      reason: string;
    }
  ): Promise<
    | { ok: true; wallet: UserGeoWallet; ledgerEntry: GeoCreditLedgerEntry }
    | { ok: false; error: string }
  > {
    const cleanReason = (input.reason || '').trim().slice(0, 200);
    if (!cleanReason) {
      return { ok: false, error: '请填写人工调账原因，便于用户账本与系统审计追踪。' };
    }
    const delta = Number(input.delta);
    if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 1000000) {
      return { ok: false, error: '调账积分必须为非零整数（单次绝对值不超过 1,000,000）。' };
    }

    const cfg = await this.getConfig(env);
    const bucketLabel = input.bucket === 'permanent' ? '永久积分' : '周期积分';
    const signLabel = delta > 0 ? `+${delta}` : `${delta}`;
    const detail = `管理员人工调账（${bucketLabel} ${signLabel}）：${cleanReason}`;
    const insufficient = (balance: number) => `${bucketLabel}不足：当前 ${balance}，无法扣减 ${Math.abs(delta)}。`;
    let receipt: User;
    let ledgerEntry: GeoCreditLedgerEntry;
    if (env.DB) {
      const committed = await commitGeoBalance(env.DB, {
        userId: input.userId, action: 'admin_adjust', bucket: input.bucket, delta, detail,
      });
      if (!committed) {
        const row = await env.DB.prepare('SELECT geo_credits, geo_permanent_credits FROM users WHERE id = ?')
          .bind(input.userId).first<{ geo_credits: number; geo_permanent_credits: number }>();
        if (!row) return { ok: false, error: '未找到目标用户账号。' };
        const current = Math.max(0, input.bucket === 'permanent' ? row.geo_permanent_credits : row.geo_credits);
        if (current + delta < 0) return { ok: false, error: insufficient(current) };
        throw new Error('D1 GEO adjustment not confirmed');
      }
      receipt = committed.user;
      ledgerEntry = committed.ledgerEntry;
    } else {
      const target = getMemoryStore().users.find(u => u.id === input.userId);
      if (!target) return { ok: false, error: '未找到目标用户账号。' };
      const u = await this._ensureGeoUserRecord(env, target);
      const key = input.bucket === 'permanent' ? 'geoPermanentCredits' : 'geoCredits';
      const current = Math.max(0, u[key] ?? 0);
      if (current + delta < 0) return { ok: false, error: insufficient(current) };
      u[key] = current + delta;
      receipt = { ...u };
      ledgerEntry = await this._appendGeoLedger(env, {
        userId: u.id, action: 'admin_adjust', delta, bucket: input.bucket, domain: '', detail,
        balanceAfter: Math.max(0, u.geoCredits ?? 0) + Math.max(0, u.geoPermanentCredits ?? 0),
      });
    }

    await this.logAudit(
      env,
      'Admin GEO Credit Adjust',
      operator,
      delta > 0 ? 'success' : 'warning',
      `${receipt.email || receipt.id} ${input.bucket} ${signLabel} pts -> balance ${ledgerEntry.balanceAfter} (${cleanReason})`
    );

    const wallet = await this._geoReceiptWallet(env, cfg, receipt);
    return { ok: true, wallet, ledgerEntry };
  },

  async adminToggleHostedGeoAsset(
    env: CloudflareEnv,
    operator: string,
    domain: string,
    isActive: boolean,
    reason?: string
  ): Promise<GeoHostedAsset | null> {
    const clean = (domain || '').trim().toLowerCase();
    if (!clean) return null;
    const existing = await this.getHostedGeoAssetByDomain(env, clean);
    if (!existing) return null;

    const now = new Date().toISOString();
    existing.isActive = Boolean(isActive);
    existing.updatedAt = now;

    if (env.DB) {
      await env.DB.prepare(
        'UPDATE geo_hosted_assets SET is_active = ?, updated_at = ? WHERE domain = ?'
      )
        .bind(existing.isActive ? 1 : 0, now, clean)
        .run();
    } else {
      const target = getMemoryStore().geoHostedAssets.find((a) => a.domain.toLowerCase() === clean);
      if (target) {
        target.isActive = existing.isActive;
        target.updatedAt = now;
      }
    }

    await this.logAudit(
      env,
      existing.isActive ? 'Resume GEO Edge Hosting' : 'Pause GEO Edge Hosting',
      operator,
      existing.isActive ? 'success' : 'warning',
      `${clean} (v${existing.version}) -> ${existing.isActive ? 'active' : 'paused'}${reason ? ` · ${reason.trim().slice(0, 120)}` : ''}`
    );

    return existing;
  },

  async getAdminGeoOverview(env: CloudflareEnv): Promise<{
    summary: {
      totalAudits: number;
      totalHosted: number;
      activeHosted: number;
      totalPushes: number;
      deliveredPushes: number;
      pushSuccessRate: number | null;
      totalPointsConsumed: number;
      totalPointsGranted: number;
      totalActiveBalance: number;
    };
    userWallets: Array<{
      user: User;
      wallet: UserGeoWallet;
      totalSpent: number;
      auditCount: number;
      hostedCount: number;
    }>;
    hostedAssets: Array<GeoHostedAsset & { ownerName: string; ownerEmail: string }>;
    recentLedger: Array<GeoCreditLedgerEntry & { userName: string; userEmail: string }>;
    recentPushes: Array<GeoPushLog & { ownerName: string; ownerEmail: string }>;
    recentAudits: GeoAuditSnapshot[];
    dailySeries: Array<{ label: string; audits: number; spent: number }>;
  }> {
    const [users, audits, hostedAssets, pushLogs, ledger] = await Promise.all([
      this.getUsers(env),
      this.getGeoAudits(env, { limit: 200 }),
      this.getHostedGeoAssets(env),
      this.getGeoPushLogs(env, undefined, 100),
      this.getAllGeoCreditLedger(env, 150),
    ]);

    const userMap = new Map(users.map((u) => [u.id, u]));
    const computeNetConsumed = (entries: GeoCreditLedgerEntry[]) => {
      const rawSpent = entries
        .filter((l) => l.delta < 0)
        .reduce((acc, l) => acc + Math.abs(l.delta), 0);
      const refunded = entries
        .filter((l) => l.action === 'credit_refund' && l.delta > 0)
        .reduce((acc, l) => acc + l.delta, 0);
      return Math.max(0, rawSpent - refunded);
    };

    const userWallets = await Promise.all(
      users.map(async (u) => {
        const wallet = await this.getUserGeoWallet(env, u);
        const totalSpent = computeNetConsumed(ledger.filter((l) => l.userId === u.id));
        const auditCount = audits.filter((a) => a.ownerId === u.id).length;
        const hostedCount = hostedAssets.filter((h) => h.ownerId === u.id && h.isActive).length;
        return { user: u, wallet, totalSpent, auditCount, hostedCount };
      })
    );

    const totalPointsConsumed = computeNetConsumed(ledger);
    const totalPointsGranted = ledger
      .filter((l) => l.delta > 0 && l.action !== 'credit_refund')
      .reduce((acc, l) => acc + l.delta, 0);
    const totalActiveBalance = userWallets.reduce((acc, item) => acc + item.wallet.totalPoints, 0);
    const activeHosted = hostedAssets.filter((h) => h.isActive).length;
    const deliveredPushes = pushLogs.filter((p) => p.status === 'delivered').length;
    const pushSuccessRate =
      pushLogs.length > 0 ? Math.round((deliveredPushes / pushLogs.length) * 100) : null;

    // Build honest 7-day rolling series from real audits & ledger timestamps
    const today = new Date();
    const dailySeries: Array<{ label: string; audits: number; spent: number }> = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today.getTime() - i * 86400000);
      const dayKey = d.toISOString().slice(0, 10);
      const label = i === 0 ? '今日' : i === 1 ? '昨天' : dayKey.slice(5);
      const dayAudits = audits.filter((a) => (a.createdAt || '').startsWith(dayKey)).length;
      const daySpent = computeNetConsumed(ledger.filter((l) => (l.createdAt || '').startsWith(dayKey)));
      dailySeries.push({ label, audits: dayAudits, spent: daySpent });
    }

    return {
      summary: {
        totalAudits: audits.length,
        totalHosted: hostedAssets.length,
        activeHosted,
        totalPushes: pushLogs.length,
        deliveredPushes,
        pushSuccessRate,
        totalPointsConsumed,
        totalPointsGranted,
        totalActiveBalance,
      },
      userWallets,
      hostedAssets: hostedAssets.map((h) => {
        const owner = userMap.get(h.ownerId);
        return {
          ...h,
          ownerName: owner?.name || h.ownerId,
          ownerEmail: owner?.email || '',
        };
      }),
      recentLedger: ledger.map((l) => {
        const u = userMap.get(l.userId);
        return {
          ...l,
          userName: u?.name || l.userId,
          userEmail: u?.email || '',
        };
      }),
      recentPushes: pushLogs.map((p) => {
        const owner = userMap.get(p.ownerId);
        return {
          ...p,
          ownerName: owner?.name || p.ownerId,
          ownerEmail: owner?.email || '',
        };
      }),
      recentAudits: audits.slice(0, 30),
      dailySeries,
    };
  },

  // =========================================================================
  // Layer 2-4 Content Safety Scans & Public Abuse Reports
  // =========================================================================

  async getDomainsForSafetyScan(
    env: CloudflareEnv,
    limit = 2
  ): Promise<Array<{ domainId: string; domainName: string; registrationId?: string; lastCleanContentHash?: string }>> {
    const safeLimit = Math.max(1, Math.min(2, Math.floor(limit || 2)));
    if (env.DB) {
      try {
        const res = await env.DB.prepare(
          `SELECT d.id AS domain_id, d.full_address AS domain_name, r.id AS registration_id
           FROM domains d
           INNER JOIN registrations r ON (r.domain_id = d.id OR LOWER(r.domain_name) = LOWER(d.full_address))
           WHERE r.status = 'active'
           ORDER BY d.last_scanned_at ASC NULLS FIRST, r.registered_at ASC
           LIMIT ?`
        )
          .bind(safeLimit)
          .all<{ domain_id: string; domain_name: string; registration_id: string }>();

        const rows = res.results || [];
        const out: Array<{ domainId: string; domainName: string; registrationId?: string; lastCleanContentHash?: string }> = [];
        for (const row of rows) {
          const prev = await env.DB.prepare(
            `SELECT content_hash, verdict FROM domain_safety_scans
             WHERE domain_id = ? ORDER BY scanned_at DESC LIMIT 1`
          )
            .bind(row.domain_id)
            .first<{ content_hash: string; verdict: string }>();
          out.push({
            domainId: row.domain_id,
            domainName: row.domain_name,
            registrationId: row.registration_id,
            lastCleanContentHash: prev?.verdict === 'clean' && prev.content_hash ? prev.content_hash : undefined,
          });
        }
        return out;
      } catch (err) {
        console.warn('D1 getDomainsForSafetyScan fallback:', err);
        return [];
      }
    }

    const mem = getMemoryStore();
    const activeRegs = mem.registrations.filter((r) => r.status === 'active');
    const candidates = activeRegs
      .map((r) => {
        const dom = mem.domains.find(
          (d) => d.id === r.domainId || d.fullAddress.toLowerCase() === r.domainName.toLowerCase()
        );
        const domainId = dom?.id || r.domainId || '';
        const scannedAt = mem.domainLastScannedAt[domainId] || '';
        const prevScan = mem.safetyScans.find((s) => s.domainId === domainId);
        return {
          domainId,
          domainName: r.domainName,
          registrationId: r.id,
          scannedAt,
          lastCleanContentHash:
            prevScan?.verdict === 'clean' && prevScan.contentHash ? prevScan.contentHash : undefined,
        };
      })
      .filter((c) => Boolean(c.domainId))
      .sort((a, b) => {
        if (!a.scannedAt && !b.scannedAt) return 0;
        if (!a.scannedAt) return -1;
        if (!b.scannedAt) return 1;
        return a.scannedAt.localeCompare(b.scannedAt);
      })
      .slice(0, safeLimit);

    return candidates.map(({ scannedAt: _ts, ...rest }) => rest);
  },

  async recordSafetyScan(
    env: CloudflareEnv,
    input: {
      domainId: string;
      domainName: string;
      registrationId?: string;
      result: SafetyEvaluationResult;
    },
    operator = 'system:safety-scanner'
  ): Promise<DomainSafetyScan> {
    const id = `scan_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const nowIso = new Date().toISOString();
    const res = input.result;

    const record: DomainSafetyScan = {
      id,
      domainId: input.domainId,
      domainName: input.domainName.toLowerCase(),
      registrationId: input.registrationId,
      httpStatus: res.httpStatus,
      finalUrl: res.finalUrl,
      redirectHops: res.redirectHops,
      contentHash: res.contentHash,
      verdict: res.verdict,
      category: res.category,
      riskScore: res.riskScore,
      signals: res.signals,
      aiProvider: res.aiProvider,
      evidence: res.evidence,
      actionTaken: res.actionTaken,
      scannedAt: nowIso,
    };

    if (env.DB) {
      await env.DB.prepare(
        `INSERT INTO domain_safety_scans (
          id, domain_id, domain_name, registration_id, http_status, final_url, redirect_hops,
          content_hash, verdict, category, risk_score, signals_json, ai_provider, evidence, action_taken, scanned_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          record.id,
          record.domainId,
          record.domainName,
          record.registrationId || null,
          record.httpStatus,
          record.finalUrl,
          record.redirectHops,
          record.contentHash,
          record.verdict,
          record.category,
          record.riskScore,
          JSON.stringify(record.signals || []),
          record.aiProvider,
          record.evidence,
          record.actionTaken,
          record.scannedAt
        )
        .run();

      await env.DB.prepare('UPDATE domains SET last_scanned_at = ? WHERE id = ?')
        .bind(nowIso, record.domainId)
        .run()
        .catch(() => {});
    } else {
      const mem = getMemoryStore();
      mem.safetyScans.unshift(record);
      if (mem.safetyScans.length > 300) mem.safetyScans.length = 300;
      mem.domainLastScannedAt[record.domainId] = nowIso;
    }

    if (record.actionTaken === 'auto_suspended') {
      if (record.registrationId) {
        await this.mutateRegistration(
          env,
          record.registrationId,
          'suspend',
          operator,
          `内容安全巡检高危自动挂起 (score=${record.riskScore}): ${record.evidence || record.category}`
        );
      }
      await this.deactivateHostedGeoAsset(env, record.domainName);
    } else if (record.verdict === 'malicious' || record.verdict === 'suspicious' || record.verdict === 'dangling') {
      await this.logAudit(
        env,
        'Content Safety Flagged',
        operator,
        'warning',
        `${record.domainName} verdict=${record.verdict} score=${record.riskScore} (${record.aiProvider})`
      );
    }

    return record;
  },

  async getSafetyScans(env: CloudflareEnv, limit = 50): Promise<DomainSafetyScan[]> {
    const safeLimit = Math.max(1, Math.min(200, Math.floor(limit || 50)));
    if (env.DB) {
      try {
        const res = await env.DB.prepare(
          'SELECT * FROM domain_safety_scans ORDER BY scanned_at DESC LIMIT ?'
        )
          .bind(safeLimit)
          .all<any>();
        return (res.results || []).map((r) => ({
          id: r.id,
          domainId: r.domain_id,
          domainName: r.domain_name,
          registrationId: r.registration_id || undefined,
          httpStatus: Number(r.http_status || 0),
          finalUrl: r.final_url || '',
          redirectHops: Number(r.redirect_hops || 0),
          contentHash: r.content_hash || '',
          verdict: (r.verdict || 'clean') as SafetyVerdict,
          category: r.category || 'legit',
          riskScore: Number(r.risk_score || 0),
          signals: (() => {
            try {
              const parsed = JSON.parse(r.signals_json || '[]');
              return Array.isArray(parsed) ? parsed : [];
            } catch {
              return [];
            }
          })(),
          aiProvider: r.ai_provider || 'heuristic',
          evidence: r.evidence || '',
          actionTaken: (r.action_taken || 'none') as SafetyActionTaken,
          scannedAt: r.scanned_at,
        }));
      } catch {
        return [];
      }
    }
    return getMemoryStore().safetyScans.slice(0, safeLimit);
  },

  async whitelistSafetyScan(
    env: CloudflareEnv,
    scanId: string,
    operator: string
  ): Promise<DomainSafetyScan | null> {
    const scans = await this.getSafetyScans(env, 200);
    const target = scans.find((s) => s.id === scanId);
    if (!target) return null;

    target.actionTaken = 'whitelisted';
    target.verdict = 'clean';

    if (env.DB) {
      await env.DB.prepare(
        "UPDATE domain_safety_scans SET action_taken = 'whitelisted', verdict = 'clean' WHERE id = ?"
      )
        .bind(scanId)
        .run();
    } else {
      const memTarget = getMemoryStore().safetyScans.find((s) => s.id === scanId);
      if (memTarget) {
        memTarget.actionTaken = 'whitelisted';
        memTarget.verdict = 'clean';
      }
    }

    await this.logAudit(
      env,
      'Safety Scan Whitelisted',
      operator,
      'info',
      `Whitelisted ${target.domainName} (scan=${scanId})`
    );
    return target;
  },

  async submitAbuseReport(
    env: CloudflareEnv,
    input: {
      domainName: string;
      reasonCategory: AbuseReasonCategory;
      evidenceUrl?: string;
      description: string;
      reporterEmail?: string;
    }
  ): Promise<AbuseReport> {
    const cleanDomain = (input.domainName || '').trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0];
    if (!cleanDomain || !cleanDomain.includes('.')) {
      throw new Error('请填写有效的被举报域名（例如 phishing.niux.com）。');
    }
    const allowedCategories: AbuseReasonCategory[] = [
      'phishing',
      'malware',
      'gambling_adult',
      'impersonation',
      'other',
    ];
    if (!allowedCategories.includes(input.reasonCategory)) {
      throw new Error('请选择有效的违规举报分类。');
    }
    const description = (input.description || '').trim().slice(0, 1500);
    if (description.length < 5) {
      throw new Error('请填写至少 5 个字的详细违规描述。');
    }

    const rawEvidence = (input.evidenceUrl || '').trim();
    const evidenceUrl =
      rawEvidence && ServerValidators.isSafeHttpUrl(rawEvidence) ? rawEvidence.slice(0, 500) : '';
    const reporterEmail = (input.reporterEmail || '').trim().slice(0, 160);
    const nowIso = new Date().toISOString();

    const report: AbuseReport = {
      id: `rep_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      domainName: cleanDomain,
      reasonCategory: input.reasonCategory,
      evidenceUrl,
      description,
      reporterEmail,
      status: 'open',
      resolutionNote: '',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    if (env.DB) {
      await env.DB.prepare(
        `INSERT INTO abuse_reports (
          id, domain_name, reason_category, evidence_url, description, reporter_email, status, resolution_note, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'open', '', ?, ?)`
      )
        .bind(
          report.id,
          report.domainName,
          report.reasonCategory,
          report.evidenceUrl || '',
          report.description,
          report.reporterEmail || '',
          nowIso,
          nowIso
        )
        .run();
    } else {
      const mem = getMemoryStore();
      mem.abuseReports.unshift(report);
      if (mem.abuseReports.length > 300) mem.abuseReports.length = 300;
    }

    await this.logAudit(
      env,
      'Submit Abuse Report',
      reporterEmail || 'anonymous',
      'warning',
      `${report.domainName} [${report.reasonCategory}] (${report.id})`
    );
    return report;
  },

  async getAbuseReports(env: CloudflareEnv, limit = 50): Promise<AbuseReport[]> {
    const safeLimit = Math.max(1, Math.min(200, Math.floor(limit || 50)));
    if (env.DB) {
      try {
        const res = await env.DB.prepare(
          'SELECT * FROM abuse_reports ORDER BY created_at DESC LIMIT ?'
        )
          .bind(safeLimit)
          .all<any>();
        return (res.results || []).map((r) => ({
          id: r.id,
          domainName: r.domain_name,
          reasonCategory: r.reason_category as AbuseReasonCategory,
          evidenceUrl: r.evidence_url || '',
          description: r.description || '',
          reporterEmail: r.reporter_email || '',
          status: (r.status || 'open') as AbuseReportStatus,
          resolutionNote: r.resolution_note || '',
          createdAt: r.created_at,
          updatedAt: r.updated_at || undefined,
        }));
      } catch {
        return [];
      }
    }
    return getMemoryStore().abuseReports.slice(0, safeLimit);
  },

  async resolveAbuseReport(
    env: CloudflareEnv,
    id: string,
    status: AbuseReportStatus,
    resolutionNote: string,
    operator: string,
    suspendDomain = false
  ): Promise<AbuseReport | null> {
    const reports = await this.getAbuseReports(env, 200);
    const target = reports.find((r) => r.id === id);
    if (!target) return null;

    const cleanNote = (resolutionNote || '').trim().slice(0, 400);
    const nowIso = new Date().toISOString();
    const shouldSuspend = suspendDomain || status === 'resolved_suspended';
    target.status = status;
    target.resolutionNote = cleanNote;
    target.updatedAt = nowIso;

    if (env.DB) {
      await env.DB.prepare(
        'UPDATE abuse_reports SET status = ?, resolution_note = ?, updated_at = ? WHERE id = ?'
      )
        .bind(status, cleanNote, nowIso, id)
        .run();
    } else {
      const memTarget = getMemoryStore().abuseReports.find((r) => r.id === id);
      if (memTarget) {
        memTarget.status = status;
        memTarget.resolutionNote = cleanNote;
        memTarget.updatedAt = nowIso;
      }
    }

    if (shouldSuspend) {
      const regs = await this.getRegistrations(env);
      const matchingReg = regs.find(
        (r) =>
          r.domainName.toLowerCase() === target.domainName.toLowerCase() &&
          r.status !== 'suspended'
      );
      if (matchingReg) {
        await this.mutateRegistration(
          env,
          matchingReg.id,
          'suspend',
          operator,
          cleanNote || `违规举报核实挂起 (${target.reasonCategory})`
        );
      }
    }

    await this.logAudit(
      env,
      'Resolve Abuse Report',
      operator,
      shouldSuspend ? 'warning' : 'info',
      `Report ${id} (${target.domainName}) -> ${status}${shouldSuspend ? ' + suspended domain' : ''}`
    );
    return target;
  },

  // =========================================================================
  // Developer Personal DNS API Keys (niux_dns_...)
  // =========================================================================

  async getUserApiKeys(env: CloudflareEnv, userId: string): Promise<UserApiKeyRecord[]> {
    if (!userId) return [];
    if (env.DB) {
      try {
        const res = await env.DB.prepare(
          `SELECT id, user_id, name, key_prefix, scopes_json, last_used_at, expires_at, revoked_at, created_at
           FROM user_api_keys
           WHERE user_id = ? AND revoked_at IS NULL
           ORDER BY created_at DESC`
        )
          .bind(userId)
          .all<any>();
        return (res.results || []).map((r) => ({
          id: r.id,
          userId: r.user_id,
          name: r.name,
          keyPrefix: r.key_prefix,
          scopes: (() => {
            try {
              const p = JSON.parse(r.scopes_json || '["dns:read","dns:write"]');
              return Array.isArray(p) ? p.map(String) : ['dns:read', 'dns:write'];
            } catch {
              return ['dns:read', 'dns:write'];
            }
          })(),
          lastUsedAt: r.last_used_at || null,
          expiresAt: r.expires_at || null,
          revokedAt: r.revoked_at || null,
          createdAt: r.created_at,
        }));
      } catch {
        return [];
      }
    }
    return getMemoryStore()
      .apiKeys.filter((k) => k.userId === userId && !k.revokedAt)
      .map(({ keyHash: _hidden, ...pub }) => pub);
  },

  async createUserApiKey(
    env: CloudflareEnv,
    user: User,
    name: string
  ): Promise<{ record: UserApiKeyRecord; secret: string }> {
    const cleanName = (name || '').trim().slice(0, 60);
    if (!cleanName) {
      throw new Error('请填写 API 密钥名称（例如：Home DDNS / Certbot ACME）。');
    }

    const existing = await this.getUserApiKeys(env, user.id);
    if (existing.length >= 5) {
      throw new Error('每位用户最多同时保留 5 个有效 API 密钥，请先吊销不再使用的旧密钥。');
    }

    const generated = await generateApiKey();
    const id = `key_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const nowIso = new Date().toISOString();
    const scopes = ['dns:read', 'dns:write'];

    const record: UserApiKeyRecord = {
      id,
      userId: user.id,
      name: cleanName,
      keyPrefix: generated.keyPrefix,
      scopes,
      lastUsedAt: null,
      expiresAt: null,
      revokedAt: null,
      createdAt: nowIso,
    };

    if (env.DB) {
      await env.DB.prepare(
        `INSERT INTO user_api_keys (id, user_id, name, key_prefix, key_hash, scopes_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(id, user.id, cleanName, generated.keyPrefix, generated.keyHash, JSON.stringify(scopes), nowIso)
        .run();
    } else {
      getMemoryStore().apiKeys.unshift({ ...record, keyHash: generated.keyHash });
    }

    await this.logAudit(
      env,
      'Create User API Key',
      user.email || user.id,
      'info',
      `Created API key "${cleanName}" (${generated.keyPrefix}...)`
    );

    return { record, secret: generated.rawKey };
  },

  async revokeUserApiKey(env: CloudflareEnv, userId: string, keyId: string): Promise<boolean> {
    if (!userId || !keyId) return false;
    const nowIso = new Date().toISOString();

    if (env.DB) {
      const res = await env.DB.prepare(
        'UPDATE user_api_keys SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL'
      )
        .bind(nowIso, keyId, userId)
        .run();
      const changed = Number(res.meta?.changes || 0) > 0;
      if (changed) {
        await this.logAudit(env, 'Revoke User API Key', userId, 'warning', `Revoked API key ${keyId}`);
      }
      return changed;
    }

    const mem = getMemoryStore();
    const target = mem.apiKeys.find((k) => k.id === keyId && k.userId === userId && !k.revokedAt);
    if (!target) return false;
    target.revokedAt = nowIso;
    await this.logAudit(env, 'Revoke User API Key', userId, 'warning', `Revoked API key ${keyId}`);
    return true;
  },

  async resolveApiKeyUser(
    env: CloudflareEnv,
    rawKey: string
  ): Promise<{ user: User; keyRecord: UserApiKeyRecord } | null> {
    if (env.DB) {
      return resolveUserByApiKey(env, rawKey);
    }
    const cleanKey = (rawKey || '').trim();
    if (!isValidApiKeyFormat(cleanKey)) return null;
    const hash = await hashApiKey(cleanKey);
    const mem = getMemoryStore();
    const hit = mem.apiKeys.find((k) => k.keyHash === hash && !k.revokedAt);
    if (!hit) return null;
    if (hit.expiresAt && Number.isFinite(Date.parse(hit.expiresAt)) && Date.parse(hit.expiresAt) <= Date.now()) {
      return null;
    }
    const user = mem.users.find((u) => u.id === hit.userId);
    if (!user) return null;
    hit.lastUsedAt = new Date().toISOString();
    const { keyHash: _hidden, ...keyRecord } = hit;
    return { user, keyRecord };
  },
};
