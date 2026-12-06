import type {
  ApprovalPolicy,
  AuditLogEntry,
  CommunityPost,
  DnsRecord,
  DomainInquiry,
  DomainListing,
  DomainOrder,
  DomainRegistrationData,
  GeoActionKey,
  GeoAuditSnapshot,
  GeoCreditLedgerEntry,
  GeoHostedAsset,
  GeoProject,
  GeoPushLog,
  GeoTierId,
  GlobalDnsRecord,
  InquiryStatus,
  Language,
  MarketStats,
  RecordType,
  ShowcaseItem,
  ShowcaseStatus,
  SystemConfig,
  User,
  UserGeoWallet,
  UserPlan,
} from '../../types';
import {
  BASE_STATS,
  DEFAULT_CONFIG,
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
import { resolveLocalizedPrice } from '../i18n';
import { revokeRecordFromEdge, syncRecordToEdge } from './cloudflare';
import { sanitizeSystemConfig, ServerValidators } from './security';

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
  geoHostedAssets: GeoHostedAsset[];
  geoProjects: GeoProject[];
  geoPushLogs: GeoPushLog[];
  geoCreditLedger: GeoCreditLedgerEntry[];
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
      geoHostedAssets: structuredClone(SEED_GEO_HOSTED_ASSETS),
      geoProjects: [],
      geoPushLogs: structuredClone(SEED_GEO_PUSH_LOGS),
      geoCreditLedger: structuredClone(SEED_GEO_CREDIT_LEDGER),
    };
  }
  return g.__NIUX_ASTRO_STORE__;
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
    approvalPolicy: (r.approval_policy === 'auto' || r.approval_policy === 'manual'
      ? r.approval_policy
      : 'inherit') as ApprovalPolicy,
    ownerId: r.owner_id || undefined,
    registeredDate: r.registered_date || undefined,
    expiryDate: r.expiry_date || undefined,
  };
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
  async getConfig(env: CloudflareEnv): Promise<SystemConfig> {
    if (env.DB) {
      const now = Date.now();
      if (configMemo && now - configMemo.at < CONFIG_MEMO_TTL_MS) {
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

  async saveConfig(env: CloudflareEnv, incoming: any, operator = 'admin'): Promise<SystemConfig> {
    const clean = sanitizeSystemConfig(incoming);
    const current = await this.getConfig(env);
    const merged = mergeSystemConfig({ ...current, ...clean });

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

    await this.logAudit(env, 'Update System Config', operator, 'info', 'Updated CMS / Plans / Security configuration');
    return merged;
  },

  // --- Zones ---
  async getZones(env: CloudflareEnv): Promise<DomainListing[]> {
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
    return getMemoryStore().zones;
  },

  async upsertZone(env: CloudflareEnv, zone: Partial<DomainListing>, operator = 'admin'): Promise<DomainListing> {
    const fullAddress = (zone.fullAddress || '').trim().toLowerCase().replace(/^\.+|\.+$/g, '');
    if (!fullAddress || !fullAddress.includes('.')) {
      throw new Error('请输入有效的根域或区域后缀（如 niux.com 或 dev.niux.com）');
    }
    const parts = fullAddress.split('.');
    const id = zone.id || `zone_${fullAddress.replace(/[^a-z0-9]/g, '_')}`;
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
          allow_registration, registration_quota, cf_zone_id, approval_policy
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
      `Zone ${item.fullAddress} (policy=${item.approvalPolicy}, cfZoneId=${item.cfZoneId || 'default'})`
    );
    return item;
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
      const res = await env.DB.prepare('SELECT * FROM domains ORDER BY created_at DESC').all<any>();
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
    const activeSuffixes = activeZones.map((z) => `.${z.fullAddress}`);
    const { label, suffix } = splitDomainWithSuffix(rawInput, preferredSuffix, activeSuffixes);
    const fullAddress = `${label}${suffix}`;
    const labelCheck = ServerValidators.validateSubdomainLabel(label, config.security.reservedPrefixes);
    const { effectiveMode, zonePolicy, matchedZone } = resolveEffectiveApprovalPolicy(
      fullAddress,
      config,
      zones
    );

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
      description: `${fullAddress} 可免费即时开通并配置 Cloudflare 边缘 DNS。`,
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

    const activeSuffixes = zones.filter((z) => z.allowRegistration).map((z) => `.${z.fullAddress}`);
    const { label, suffix } = splitDomainWithSuffix(input.domainName, input.preferredSuffix, activeSuffixes);
    const fullAddress = `${label}${suffix}`;
    const isAdmin = user.role === 'admin';

    const labelCheck = ServerValidators.validateSubdomainLabel(label, config.security.reservedPrefixes);
    if (!labelCheck.valid) {
      throw new Error(labelCheck.reason || '子域名前缀不符合规则或属于保留字');
    }

    const valCheck = ServerValidators.validateDnsValue(input.initialRecordType, input.initialRecordValue);
    if (!valCheck.valid) {
      throw new Error(valCheck.reason || '初始 DNS 解析值不合法');
    }

    if (!isAdmin) {
      const blocked = ServerValidators.isBlockedTarget(input.initialRecordValue, config.security.blockedTargets);
      if (blocked.blocked) {
        throw new Error(`解析目标命中风控黑名单（${blocked.matched}），已被拦截。`);
      }

      const plan = config.plans[user.plan || 'free'];
      if (plan && !plan.allowedRecordTypes.includes(input.initialRecordType)) {
        throw new Error(`当前套餐不支持 ${input.initialRecordType} 记录类型，请升级 Pro 解锁。`);
      }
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

    const { effectiveMode, matchedZone } = resolveEffectiveApprovalPolicy(fullAddress, config, zones);
    const requiresManual = !isAdmin && effectiveMode === 'manual';
    const regStatus: DomainRegistrationData['status'] = requiresManual ? 'pending_verification' : 'active';

    const now = new Date();
    const expires = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000);
    const domainId = existing?.id || `dom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const regId = `reg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const recId = `rec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const orderId = `ord_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    const price = existing?.salePrice ?? input.paymentAmount ?? 0;
    const isPaid = Boolean(price > 0 || input.isPaid);
    const proxied = ServerValidators.canProxyRecordType(input.initialRecordType);

    let syncStatus: DnsRecord['syncStatus'] = 'paused';
    let cfRecordId: string | null = null;
    let lastError: string | undefined;

    if (!requiresManual) {
      const synced = await syncRecordToEdge(env, matchedZone?.cfZoneId, fullAddress, {
        type: input.initialRecordType,
        value: input.initialRecordValue.trim(),
        ttl: 300,
        proxied,
      });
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
          allow_registration, cf_zone_id, owner_id, registered_date, expiry_date
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'USD', ?, ?, ?, ?, 'sold', 'buy_now', ?, 0, 0, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          status = 'sold', owner_id = excluded.owner_id, dns_status = excluded.dns_status,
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
      requiresManual ? 'Register Domain (Pending Review)' : 'Register Domain',
      user.email || user.id,
      'success',
      `${fullAddress} [${regStatus}] (${dnsRecord.recordType} -> ${dnsRecord.value})`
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
      }));
    } else {
      const mem = getMemoryStore();
      list = ownerId ? mem.registrations.filter((r) => r.ownerId === ownerId) : mem.registrations;
    }
    return list;
  },

  async mutateRegistration(
    env: CloudflareEnv,
    id: string,
    action: 'approve' | 'reject' | 'suspend' | 'reactivate' | 'renew',
    operator: string,
    reason?: string
  ): Promise<{ registration: DomainRegistrationData; affectedDnsCount: number; failedDnsCount: number }> {
    const regs = await this.getRegistrations(env);
    const reg = regs.find((r) => r.id === id);
    if (!reg) throw new Error('未找到对应的注册记录');

    const domains = await this.getDomains(env);
    const zones = await this.getZones(env);
    const dom = domains.find((d) => d.id === reg.domainId || d.fullAddress.toLowerCase() === reg.domainName.toLowerCase());
    const domainId = dom?.id || reg.domainId || '';
    const matchedZone = resolveEffectiveApprovalPolicy(reg.domainName, undefined, zones).matchedZone;
    const cfZoneId = dom?.cfZoneId || matchedZone?.cfZoneId;

    let affectedDnsCount = 0;
    let failedDnsCount = 0;

    const pauseAll = async () => {
      const recs = await this.getDomainRecords(env, domainId);
      for (const rec of recs) {
        const fqdn = rec.host === '@' ? reg.domainName : `${rec.host}.${reg.domainName}`;
        await revokeRecordFromEdge(env, cfZoneId, fqdn, { type: rec.recordType, cfRecordId: rec.cfRecordId });
        if (env.DB) {
          await env.DB.prepare(
            "UPDATE domain_records SET is_active = 0, cf_record_id = NULL, sync_status = 'paused', updated_at = CURRENT_TIMESTAMP WHERE id = ?"
          )
            .bind(rec.id)
            .run();
        } else {
          rec.isActive = false;
          rec.cfRecordId = undefined;
          rec.syncStatus = 'paused';
          rec.lastUpdated = new Date().toISOString();
        }
        affectedDnsCount += 1;
      }
    };

    const restoreAll = async () => {
      const recs = await this.getDomainRecords(env, domainId);
      for (const rec of recs) {
        const fqdn = rec.host === '@' ? reg.domainName : `${rec.host}.${reg.domainName}`;
        const synced = await syncRecordToEdge(env, cfZoneId, fqdn, {
          type: rec.recordType,
          value: rec.value,
          ttl: rec.ttl || 300,
          proxied: rec.proxied,
          priority: rec.priority,
          cfRecordId: rec.cfRecordId,
        });
        if (env.DB) {
          await env.DB.prepare(
            'UPDATE domain_records SET is_active = 1, cf_record_id = ?, sync_status = ?, last_error = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
          )
            .bind(synced.cfRecordId, synced.syncStatus, synced.error || null, rec.id)
            .run();
        } else {
          rec.isActive = true;
          rec.cfRecordId = synced.cfRecordId || undefined;
          rec.syncStatus = synced.syncStatus;
          rec.lastError = synced.error;
          rec.lastUpdated = new Date().toISOString();
        }
        if (synced.syncStatus === 'failed') failedDnsCount += 1;
        else affectedDnsCount += 1;
      }
    };

    if (action === 'approve' || action === 'reactivate') {
      await restoreAll();
      reg.status = 'active';
      reg.suspendReason = undefined;
      if (env.DB) {
        await env.DB.prepare("UPDATE registrations SET status = 'active', suspend_reason = NULL WHERE id = ?")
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
      await pauseAll();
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
      await this.logAudit(
        env,
        action === 'reject' ? 'Reject Registration' : 'Suspend Domain',
        operator,
        'warning',
        `${reg.domainName} suspended (${reg.suspendReason}); paused ${affectedDnsCount} live DNS record(s)`
      );
    } else if (action === 'renew') {
      const base = new Date(reg.expiresAt || Date.now());
      const nextExp = new Date(Math.max(base.getTime(), Date.now()) + 365 * 24 * 60 * 60 * 1000);
      reg.expiresAt = nextExp.toISOString();
      if (env.DB) {
        await env.DB.prepare('UPDATE registrations SET expires_at = ? WHERE id = ?').bind(reg.expiresAt, id).run();
        if (domainId) {
          await env.DB.prepare('UPDATE domains SET expiry_date = ? WHERE id = ?')
            .bind(reg.expiresAt.split('T')[0], domainId)
            .run();
        }
      } else if (dom) {
        dom.expiryDate = reg.expiresAt.split('T')[0];
      }
      await this.logAudit(env, 'Renew Domain (+1Y)', operator, 'success', `Renewed ${reg.domainName} until ${reg.expiresAt.split('T')[0]}`);
    }

    return { registration: reg, affectedDnsCount, failedDnsCount };
  },

  async releaseRegistration(env: CloudflareEnv, id: string, operator: string): Promise<void> {
    const regs = await this.getRegistrations(env);
    const reg = regs.find((r) => r.id === id);
    if (!reg) return;

    const domains = await this.getDomains(env);
    const zones = await this.getZones(env);
    const dom = domains.find((d) => d.id === reg.domainId || d.fullAddress.toLowerCase() === reg.domainName.toLowerCase());
    const domainId = dom?.id || reg.domainId || '';
    const cfZoneId = dom?.cfZoneId || resolveEffectiveApprovalPolicy(reg.domainName, undefined, zones).matchedZone?.cfZoneId;

    const recs = await this.getDomainRecords(env, domainId);
    for (const rec of recs) {
      const fqdn = rec.host === '@' ? reg.domainName : `${rec.host}.${reg.domainName}`;
      await revokeRecordFromEdge(env, cfZoneId, fqdn, { type: rec.recordType, cfRecordId: rec.cfRecordId });
    }

    if (env.DB) {
      if (domainId) {
        await env.DB.prepare('DELETE FROM domain_records WHERE domain_id = ?').bind(domainId).run();
        await env.DB.prepare("UPDATE domains SET status = 'available', owner_id = NULL WHERE id = ?").bind(domainId).run();
      }
      await env.DB.prepare('DELETE FROM registrations WHERE id = ?').bind(id).run();
    } else {
      const mem = getMemoryStore();
      mem.records = mem.records.filter((r) => r.domainId !== domainId);
      mem.registrations = mem.registrations.filter((r) => r.id !== id);
      if (dom) {
        dom.status = 'available';
        dom.ownerId = undefined;
      }
    }

    await this.logAudit(env, 'Force Release Domain', operator, 'warning', `Released ${reg.domainName} and purged ${recs.length} DNS record(s)`);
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

    const reg = regs.find((r) => r.domainId === dom.id || r.domainName.toLowerCase() === dom.fullAddress.toLowerCase());
    if (!isAdmin && reg && (reg.status === 'suspended' || reg.status === 'pending_verification')) {
      throw new Error('当前域名处于挂起或待审核状态，暂不可修改解析记录');
    }

    const host = (input.host || '@').trim().toLowerCase() || '@';
    const cleanVal = input.value.trim();
    const valCheck = ServerValidators.validateDnsValue(input.recordType, cleanVal);
    if (!valCheck.valid) throw new Error(valCheck.reason || 'DNS 记录值格式不合法');

    if (!isAdmin) {
      const blocked = ServerValidators.isBlockedTarget(cleanVal, config.security.blockedTargets);
      if (blocked.blocked) throw new Error(`解析目标命中风控黑名单（${blocked.matched}），禁止配置`);

      const plan = config.plans[user.plan || 'free'];
      if (plan && !plan.allowedRecordTypes.includes(input.recordType)) {
        throw new Error(`当前套餐不支持 ${input.recordType} 记录，请升级 Pro`);
      }
    }

    const existingRecs = await this.getDomainRecords(env, dom.id);
    const existing = input.id ? existingRecs.find((r) => r.id === input.id) : undefined;
    const recId = existing?.id || `rec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const fqdn = host === '@' ? dom.fullAddress : `${host}.${dom.fullAddress}`;
    const cfZoneId = dom.cfZoneId || resolveEffectiveApprovalPolicy(dom.fullAddress, config, zones).matchedZone?.cfZoneId;
    const proxied = ServerValidators.canProxyRecordType(input.recordType) ? Boolean(input.proxied) : false;

    const synced = await syncRecordToEdge(env, cfZoneId, fqdn, {
      type: input.recordType,
      value: cleanVal,
      ttl: Number(input.ttl || 300),
      proxied,
      priority: input.priority,
      cfRecordId: existing?.cfRecordId,
    });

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
      isActive: true,
      lastUpdated: new Date().toISOString(),
    };

    if (env.DB) {
      await env.DB.prepare(
        `INSERT INTO domain_records (
          id, domain_id, host, type, value, ttl, proxied, priority, cf_record_id, sync_status, last_error, is_active, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, CURRENT_TIMESTAMP)
        ON CONFLICT(id) DO UPDATE SET
          host = excluded.host, type = excluded.type, value = excluded.value, ttl = excluded.ttl,
          proxied = excluded.proxied, priority = excluded.priority, cf_record_id = excluded.cf_record_id,
          sync_status = excluded.sync_status, last_error = excluded.last_error, is_active = 1, updated_at = CURRENT_TIMESTAMP`
      )
        .bind(
          saved.id, saved.domainId, saved.host, saved.recordType, saved.value, saved.ttl,
          saved.proxied ? 1 : 0, saved.priority ?? null, saved.cfRecordId || null,
          saved.syncStatus, saved.lastError || null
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
      'Save DNS Record',
      user.email || user.id,
      saved.syncStatus === 'failed' ? 'error' : 'success',
      `${fqdn} ${saved.recordType} -> ${saved.value} [${saved.syncStatus}]`
    );
    return saved;
  },

  async deleteDomainRecord(env: CloudflareEnv, user: User, domainId: string, recordId: string, reason?: string): Promise<void> {
    const [domains, zones] = await Promise.all([this.getDomains(env), this.getZones(env)]);
    const dom = domains.find((d) => d.id === domainId);
    if (!dom) throw new Error('未找到目标域名');

    const isAdmin = user.role === 'admin';
    if (!isAdmin && dom.ownerId !== user.id) throw new Error('无权删除该 DNS 记录');

    const recs = await this.getDomainRecords(env, domainId);
    const target = recs.find((r) => r.id === recordId);
    if (!target) return;

    const fqdn = target.host === '@' ? dom.fullAddress : `${target.host}.${dom.fullAddress}`;
    const cfZoneId = dom.cfZoneId || resolveEffectiveApprovalPolicy(dom.fullAddress, undefined, zones).matchedZone?.cfZoneId;
    await revokeRecordFromEdge(env, cfZoneId, fqdn, { type: target.recordType, cfRecordId: target.cfRecordId });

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
    const { records } = await this.getGlobalDnsRecords(env);
    const target = records.find((r) => r.id === recordId);
    if (!target) return null;

    const synced = await syncRecordToEdge(env, target.cfZoneId, target.fqdn, {
      type: target.recordType,
      value: target.value,
      ttl: target.ttl || 300,
      proxied: target.proxied,
      priority: target.priority,
      cfRecordId: target.cfRecordId,
    });

    if (env.DB) {
      await env.DB.prepare(
        'UPDATE domain_records SET is_active = 1, cf_record_id = ?, sync_status = ?, last_error = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
      )
        .bind(synced.cfRecordId, synced.syncStatus, synced.error || null, recordId)
        .run();
    } else {
      const raw = getMemoryStore().records.find((r) => r.id === recordId);
      if (raw) {
        raw.isActive = true;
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

    return { ...target, syncStatus: synced.syncStatus, cfRecordId: synced.cfRecordId || undefined, lastError: synced.error };
  },

  async toggleGlobalDnsPause(env: CloudflareEnv, recordId: string, pause: boolean, operator: string): Promise<void> {
    const { records } = await this.getGlobalDnsRecords(env);
    const target = records.find((r) => r.id === recordId);
    if (!target) throw new Error('未找到该 DNS 记录');

    if (pause) {
      await revokeRecordFromEdge(env, target.cfZoneId, target.fqdn, {
        type: target.recordType,
        cfRecordId: target.cfRecordId,
      });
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
      const res = await env.DB.prepare('SELECT id, name, email, avatar, role, plan, username FROM users ORDER BY created_at DESC').all<any>();
      return (res.results || []).map((r) => ({
        id: r.id,
        name: r.name || 'User',
        email: r.email || '',
        avatar: r.avatar || '',
        role: r.role === 'admin' ? 'admin' : 'user',
        plan: r.plan === 'pro' ? 'pro' : 'free',
        username: r.username || undefined,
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
      const row = await env.DB.prepare('SELECT id, name, email, avatar, role, plan FROM users WHERE id = ?').bind(id).first<any>();
      await this.logAudit(env, 'Update User', operator, 'info', `Updated user ${id}: ${JSON.stringify(updates)}`);
      return row ? { id: row.id, name: row.name, email: row.email, avatar: row.avatar, role: row.role, plan: row.plan } : null;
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

  async getUserGeoWallet(env: CloudflareEnv, user: User): Promise<UserGeoWallet> {
    const [cfg, u, hosted] = await Promise.all([
      this.getConfig(env),
      this._ensureGeoUserRecord(env, user),
      this.getHostedGeoAssets(env, user.id),
    ]);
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
      hostedDomainsCount: hosted.filter((h) => h.isActive).length,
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
    | { ok: true; cost: number; wallet: UserGeoWallet; ledgerEntry: GeoCreditLedgerEntry }
    | { ok: false; error: string; required: number; available: number }
  > {
    const cfg = await this.getConfig(env);
    const cost = Math.max(0, Number(cfg.geoConfig.actionCosts[actionKey] ?? 0));
    const u = await this._ensureGeoUserRecord(env, user);
    const monthly = Math.max(0, Number(u.geoCredits ?? 0));
    const permanent = Math.max(0, Number(u.geoPermanentCredits ?? 0));
    const total = monthly + permanent;

    if (total < cost) {
      return {
        ok: false,
        error: `积分不足：本次操作需消耗 ${cost} 积分，当前可用 ${total} 积分。可免费领取月度积分或购入永久加油包。`,
        required: cost,
        available: total,
      };
    }

    // Deduct monthly/free bucket first, then permanent pack credits
    let newMonthly = monthly;
    let newPermanent = permanent;
    let bucket: 'monthly' | 'permanent' | 'mixed' = 'monthly';
    if (monthly >= cost) {
      newMonthly = monthly - cost;
      bucket = 'monthly';
    } else {
      const remainder = cost - monthly;
      newMonthly = 0;
      newPermanent = permanent - remainder;
      bucket = monthly > 0 ? 'mixed' : 'permanent';
    }

    if (env.DB) {
      await env.DB.prepare(
        'UPDATE users SET geo_credits = ?, geo_permanent_credits = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
      )
        .bind(newMonthly, newPermanent, u.id)
        .run();
    } else {
      u.geoCredits = newMonthly;
      u.geoPermanentCredits = newPermanent;
    }

    const balanceAfter = newMonthly + newPermanent;
    const ledgerEntry = await this._appendGeoLedger(env, {
      userId: u.id,
      action: actionKey,
      delta: -cost,
      balanceAfter,
      bucket,
      domain,
      detail,
    });
    const wallet = await this.getUserGeoWallet(env, user);
    return { ok: true, cost, wallet, ledgerEntry };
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
    if ((u.geoLastFreeClaim || '') === currentMonth) {
      return { ok: false, error: `本月（${currentMonth}）免费积分已领取，下月 1 日将自动刷新。` };
    }
    const monthly = Math.max(0, Number(u.geoCredits ?? 0));
    const cap = cfg.geoConfig.freeBalanceCap;
    if (monthly >= cap) {
      return { ok: false, error: `当前免费/周期积分已达上限 ${cap}，消耗后再领取可避免浪费。` };
    }
    const granted = Math.min(cfg.geoConfig.freeMonthlyGrant, cap - monthly);
    const newMonthly = monthly + granted;
    const permanent = Math.max(0, Number(u.geoPermanentCredits ?? 0));

    if (env.DB) {
      await env.DB.prepare(
        'UPDATE users SET geo_credits = ?, geo_last_free_claim = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
      )
        .bind(newMonthly, currentMonth, u.id)
        .run();
    } else {
      u.geoCredits = newMonthly;
      u.geoLastFreeClaim = currentMonth;
    }

    const ledgerEntry = await this._appendGeoLedger(env, {
      userId: u.id,
      action: 'free_monthly_claim',
      delta: granted,
      balanceAfter: newMonthly + permanent,
      bucket: 'monthly',
      domain: '',
      detail: `领取 ${currentMonth} 免费 GEO/SEO 月度积分 +${granted}`,
    });
    const wallet = await this.getUserGeoWallet(env, user);
    return { ok: true, granted, wallet, ledgerEntry };
  },

  async upgradeGeoTier(
    env: CloudflareEnv,
    user: User,
    rawTierId: string,
    lang: Language = 'zh'
  ): Promise<{ wallet: UserGeoWallet; ledgerEntry: GeoCreditLedgerEntry; order: DomainOrder }> {
    const tierId = normalizeGeoTierId(rawTierId);
    const cfg = await this.getConfig(env);
    const tierCfg = cfg.geoConfig.tiers[tierId];
    if (!tierCfg) throw new Error('无效的会员订阅方案');

    const u = await this._ensureGeoUserRecord(env, user);
    const grant = Math.max(0, tierCfg.monthlyPointsGrant);
    const newMonthly = Math.max(Number(u.geoCredits ?? 0), 0) + grant;
    const permanent = Math.max(0, Number(u.geoPermanentCredits ?? 0));
    const localized = resolveLocalizedPrice(tierCfg, lang);

    if (env.DB) {
      await env.DB.prepare(
        'UPDATE users SET geo_plan = ?, plan = ?, geo_credits = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
      )
        .bind(tierId, tierId, newMonthly, u.id)
        .run();
    } else {
      u.geoTier = tierId;
      u.plan = tierId;
      u.geoCredits = newMonthly;
    }

    const order: DomainOrder = {
      id: `ord_geo_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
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
    if (env.DB) {
      await env.DB.prepare(
        'INSERT INTO domain_orders (id, domain_name, buyer_id, buyer_name, buyer_email, amount, currency, payment_method, order_type, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      )
        .bind(order.id, order.domainName, order.buyerId, order.buyerName, order.buyerEmail, order.amount, order.currency, order.paymentMethod, order.orderType, order.status)
        .run();
    } else {
      getMemoryStore().orders.unshift(order);
    }

    const ledgerEntry = await this._appendGeoLedger(env, {
      userId: u.id,
      action: 'tier_upgrade',
      delta: grant,
      balanceAfter: newMonthly + permanent,
      bucket: 'monthly',
      domain: '',
      detail: `开通/切换「${tierCfg.nameZh}」，同步生效域名配额并发放月度积分 +${grant}（${localized.formatted}/月）`,
    });
    await this.logAudit(env, 'Membership Tier Upgrade', u.email || u.id, 'success', `Switched to ${tierId} (+${grant} pts, ${localized.formatted} ${localized.currency})`);
    const wallet = await this.getUserGeoWallet(env, { ...user, plan: tierId, geoTier: tierId });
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
    const monthly = Math.max(0, Number(u.geoCredits ?? 0));
    const newPermanent = Math.max(0, Number(u.geoPermanentCredits ?? 0)) + pack.points;
    const localized = resolveLocalizedPrice(pack, lang);

    if (env.DB) {
      await env.DB.prepare(
        'UPDATE users SET geo_permanent_credits = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
      )
        .bind(newPermanent, u.id)
        .run();
    } else {
      u.geoPermanentCredits = newPermanent;
    }

    const order: DomainOrder = {
      id: `ord_pack_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      domainName: `GEO Credits · ${lang === 'zh' ? pack.nameZh : pack.nameEn} (${pack.points} pts)`,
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
    if (env.DB) {
      await env.DB.prepare(
        'INSERT INTO domain_orders (id, domain_name, buyer_id, buyer_name, buyer_email, amount, currency, payment_method, order_type, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      )
        .bind(order.id, order.domainName, order.buyerId, order.buyerName, order.buyerEmail, order.amount, order.currency, order.paymentMethod, order.orderType, order.status)
        .run();
    } else {
      getMemoryStore().orders.unshift(order);
    }

    const ledgerEntry = await this._appendGeoLedger(env, {
      userId: u.id,
      action: 'pack_purchase',
      delta: pack.points,
      balanceAfter: monthly + newPermanent,
      bucket: 'permanent',
      domain: '',
      detail: `购入「${pack.nameZh}」+${pack.points} 永久积分（${localized.formatted} ${localized.currency}）`,
    });
    await this.logAudit(env, 'GEO Credit Pack Purchase', u.email || u.id, 'success', `${pack.id}: +${pack.points} permanent pts (${localized.formatted} ${localized.currency})`);
    const wallet = await this.getUserGeoWallet(env, user);
    return { wallet, ledgerEntry, order };
  },

  async saveGeoAudit(env: CloudflareEnv, snapshot: GeoAuditSnapshot): Promise<GeoAuditSnapshot> {
    if (env.DB) {
      try {
        await env.DB.prepare(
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
        return snapshot;
      } catch (e) {
        console.warn('D1 saveGeoAudit warning:', e);
      }
    }
    const mem = getMemoryStore();
    mem.geoAudits.unshift(snapshot);
    if (mem.geoAudits.length > 200) mem.geoAudits.length = 200;
    return snapshot;
  },

  async getGeoAudits(
    env: CloudflareEnv,
    filters?: { ownerId?: string; domain?: string; limit?: number }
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
        return [];
      }
    }

    let list = getMemoryStore().geoAudits;
    if (filters?.ownerId) list = list.filter((a) => a.ownerId === filters.ownerId);
    if (filters?.domain) {
      const target = filters.domain.toLowerCase();
      list = list.filter((a) => a.domain.toLowerCase() === target);
    }
    return list.slice(0, limit);
  },

  async saveHostedGeoAsset(
    env: CloudflareEnv,
    input: Omit<GeoHostedAsset, 'id' | 'version' | 'publishedAt' | 'updatedAt'>
  ): Promise<GeoHostedAsset> {
    const domain = input.domain.trim().toLowerCase();
    const existing = await this.getHostedGeoAssetByDomain(env, domain);
    const now = new Date().toISOString();
    const asset: GeoHostedAsset = {
      ...input,
      id: existing?.id || `geo_asset_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      domain,
      version: (existing?.version || 0) + 1,
      publishedAt: existing?.publishedAt || now,
      updatedAt: now,
    };

    if (env.DB) {
      try {
        await env.DB.prepare(
          `INSERT INTO geo_hosted_assets (id, domain, owner_id, llms_txt, llms_full_txt, robots_txt, schema_json_ld, sitemap_xml, indexnow_key, crawler_policy_json, is_active, version, published_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
             version = excluded.version,
             updated_at = excluded.updated_at`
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
            asset.updatedAt
          )
          .run();
        return asset;
      } catch (e) {
        console.warn('D1 saveHostedGeoAsset warning:', e);
      }
    }

    const mem = getMemoryStore();
    const idx = mem.geoHostedAssets.findIndex((a) => a.domain.toLowerCase() === domain);
    if (idx >= 0) {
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

  async getHostedGeoAssetByDomain(env: CloudflareEnv, domain: string): Promise<GeoHostedAsset | null> {
    const clean = (domain || '').trim().toLowerCase();
    if (!clean) return null;
    if (env.DB) {
      try {
        const r = await env.DB.prepare('SELECT * FROM geo_hosted_assets WHERE domain = ? LIMIT 1')
          .bind(clean)
          .first<any>();
        if (!r) return null;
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
        };
      } catch {
        return null;
      }
    }
    return getMemoryStore().geoHostedAssets.find((a) => a.domain.toLowerCase() === clean) || null;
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
    const delta = Math.trunc(Number(input.delta));
    if (!Number.isFinite(delta) || delta === 0 || Math.abs(delta) > 1000000) {
      return { ok: false, error: '调账积分必须为非零整数（单次绝对值不超过 1,000,000）。' };
    }

    const users = await this.getUsers(env);
    const target = users.find((u) => u.id === input.userId);
    if (!target) {
      return { ok: false, error: '未找到目标用户账号。' };
    }

    const ensured = await this._ensureGeoUserRecord(env, target);
    const currentMonthly = Math.max(0, Number(ensured.geoCredits ?? 0));
    const currentPermanent = Math.max(0, Number(ensured.geoPermanentCredits ?? 0));

    let nextMonthly = currentMonthly;
    let nextPermanent = currentPermanent;

    if (input.bucket === 'permanent') {
      nextPermanent = currentPermanent + delta;
      if (nextPermanent < 0) {
        return {
          ok: false,
          error: `永久积分不足：当前 ${currentPermanent}，无法扣减 ${Math.abs(delta)}。`,
        };
      }
    } else {
      nextMonthly = currentMonthly + delta;
      if (nextMonthly < 0) {
        return {
          ok: false,
          error: `周期积分不足：当前 ${currentMonthly}，无法扣减 ${Math.abs(delta)}。`,
        };
      }
    }

    if (env.DB) {
      await env.DB.prepare(
        'UPDATE users SET geo_credits = ?, geo_permanent_credits = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
      )
        .bind(nextMonthly, nextPermanent, ensured.id)
        .run();
    } else {
      ensured.geoCredits = nextMonthly;
      ensured.geoPermanentCredits = nextPermanent;
    }

    const bucketLabel = input.bucket === 'permanent' ? '永久积分' : '周期积分';
    const signLabel = delta > 0 ? `+${delta}` : `${delta}`;
    const ledgerEntry = await this._appendGeoLedger(env, {
      userId: ensured.id,
      action: 'admin_adjust',
      delta,
      balanceAfter: nextMonthly + nextPermanent,
      bucket: input.bucket,
      domain: '',
      detail: `管理员人工调账（${bucketLabel} ${signLabel}）：${cleanReason}`,
    });

    await this.logAudit(
      env,
      'Admin GEO Credit Adjust',
      operator,
      delta > 0 ? 'success' : 'warning',
      `${ensured.email || ensured.id} ${input.bucket} ${signLabel} pts -> balance ${nextMonthly + nextPermanent} (${cleanReason})`
    );

    const wallet = await this.getUserGeoWallet(env, ensured);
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
      pushSuccessRate: number;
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

    const userWallets = await Promise.all(
      users.map(async (u) => {
        const wallet = await this.getUserGeoWallet(env, u);
        const totalSpent = ledger
          .filter((l) => l.userId === u.id && l.delta < 0)
          .reduce((acc, l) => acc + Math.abs(l.delta), 0);
        const auditCount = audits.filter((a) => a.ownerId === u.id).length;
        const hostedCount = hostedAssets.filter((h) => h.ownerId === u.id && h.isActive).length;
        return { user: u, wallet, totalSpent, auditCount, hostedCount };
      })
    );

    const totalPointsConsumed = ledger
      .filter((l) => l.delta < 0)
      .reduce((acc, l) => acc + Math.abs(l.delta), 0);
    const totalPointsGranted = ledger
      .filter((l) => l.delta > 0)
      .reduce((acc, l) => acc + l.delta, 0);
    const totalActiveBalance = userWallets.reduce((acc, item) => acc + item.wallet.totalPoints, 0);
    const activeHosted = hostedAssets.filter((h) => h.isActive).length;
    const deliveredPushes = pushLogs.filter((p) => p.status !== 'failed').length;
    const pushSuccessRate =
      pushLogs.length > 0 ? Math.round((deliveredPushes / pushLogs.length) * 100) : 100;

    // Build honest 7-day rolling series from real audits & ledger timestamps
    const today = new Date();
    const dailySeries: Array<{ label: string; audits: number; spent: number }> = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today.getTime() - i * 86400000);
      const dayKey = d.toISOString().slice(0, 10);
      const label = i === 0 ? '今日' : i === 1 ? '昨天' : dayKey.slice(5);
      const dayAudits = audits.filter((a) => (a.createdAt || '').startsWith(dayKey)).length;
      const daySpent = ledger
        .filter((l) => l.delta < 0 && (l.createdAt || '').startsWith(dayKey))
        .reduce((acc, l) => acc + Math.abs(l.delta), 0);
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
};
