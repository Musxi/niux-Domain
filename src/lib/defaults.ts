import type {
  AuditLogEntry,
  Category,
  CommunityPost,
  DnsRecord,
  DomainInquiry,
  DomainListing,
  DomainOrder,
  DomainRegistrationData,
  GeoAuditSnapshot,
  GeoCreditLedgerEntry,
  GeoHostedAsset,
  GeoPushLog,
  GlobalApprovalMode,
  MarketStats,
  PlanRights,
  SecurityRiskConfig,
  ShowcaseItem,
  SiteContentConfig,
  SystemConfig,
  User,
} from '../types';
import themeContract from '../../design/theme-contract.json';
import { generateGeoAssetBundle } from './geo/assets';
import { evaluateGeoSeoAudit } from './geo/engine';
import { DEFAULT_GEO_CONFIG, mergeGeoConfig } from './geo/registry';
import { DEFAULT_NIUX_THEME_SPEC, normalizeToThemeSpec, type ThemeSpecV1 } from './theme-spec';

export const CATEGORIES: Category[] = [
  { id: 'all', labelKey: 'all', icon: 'apps', colorClass: 'text-text-muted' },
  { id: 'dev', labelKey: 'dev', icon: 'terminal', colorClass: 'text-primary' },
  { id: 'finance', labelKey: 'finance', icon: 'payments', colorClass: 'text-success' },
  { id: 'commerce', labelKey: 'commerce', icon: 'storefront', colorClass: 'text-text-main' },
  { id: 'art', labelKey: 'art', icon: 'palette', colorClass: 'text-warning' },
];

export const DEFAULT_SITE_CONTENT: SiteContentConfig = {
  zh: {
    navLinks: [
      { id: 'nav_home', label: '首页', href: '/', enabled: true },
      { id: 'nav_market', label: '域名市场', href: '/marketplace', enabled: true },
      { id: 'nav_suffix', label: '后缀专区', href: '/suffix/niux-com', enabled: true },
      { id: 'nav_geo', label: 'GEO / SEO', href: '/geo-studio', enabled: true },
      { id: 'nav_pricing', label: '价格方案', href: '/pricing', enabled: true },
      { id: 'nav_help', label: '帮助', href: '/help', enabled: true },
    ],
    footerLinks: [
      { id: 'foot_home', label: '首页', href: '/', enabled: true },
      { id: 'foot_market', label: '域名市场', href: '/marketplace', enabled: true },
      { id: 'foot_geo', label: 'GEO / SEO 优化中心', href: '/geo-studio', enabled: true },
      { id: 'foot_help', label: '帮助中心', href: '/help', enabled: true },
      { id: 'foot_pricing', label: '价格方案', href: '/pricing', enabled: true },
      { id: 'foot_community', label: '开发者社区', href: '/community', enabled: true },
    ],
    heroTitle: '',
    heroSubtitle: '',
    searchPlaceholder: '输入前缀，例如 alex',
    searchButtonText: '立即查询',
    examplePrefixes: ['blog', 'docs', 'studio', 'app'],
    dnsPreviewTitle: '实时网络态势',
    dnsPreviewLatency: '全球 Anycast 边缘节点 · 12ms',
    capabilitiesTitle: '核心能力',
    capabilities: [
      { id: 'cap_dns', visualType: 'dns', title: '边缘多记录 DNS', description: 'A / CNAME / MX / TXT / NS 秒级同步全球边缘节点' },
      { id: 'cap_redirect', visualType: 'redirect', title: '毫秒级 302 跳转', description: '基于边缘路由一键直达 GitHub、文档或个人主页' },
      { id: 'cap_ssl', visualType: 'ssl', title: '自动 Edge SSL', description: '全球边缘节点自动签发并续期 HTTPS 证书', badge: '12ms' },
      { id: 'cap_quota', visualType: 'quota', title: '免费永久起步', description: '零门槛免费注册，按需随时升级 Pro 解锁全功能' },
    ],
    marketplaceTitle: '精选短前缀域名市场',
    marketplaceSubtitle: '稀缺短前缀与品牌后缀区域，支持即时下单开通或向持有人发起经纪议价',
    showcaseTitle: '开发者灵感橱窗',
    showcaseSubtitle: '看看独立开发者与团队基于平台多后缀搭建的真实线上站点',
    communityTitle: '社区最新动态',
    communitySubtitle: '分享建站实践、DNS 配置技巧与平台功能更新',
    marketplacePageTitle: '域名市场',
    marketplacePageSubtitle: '浏览精选短前缀与特色品牌后缀，支持一口价即时开通或提交经纪报价。',
    pricingPageTitle: '简单透明的一体化价格方案',
    pricingPageSubtitle: '域名解析与国内外 GEO / SEO 优化统一计费：免费永久起步，按需升级专业版或企业旗舰版，亦支持随时购入永久积分加油包。',
    communityPageTitle: '开发者社区',
    communityPageSubtitle: '交流建站经验、展示上线作品、获取 DNS 配置协助与平台公告。',
    domainDetailsTitle: '为什么选择 {domain}？',
    domainDetailsSubtitle: '即刻拥有专属开发者与品牌二级域名，提供全球边缘 DNS 解析，一键套用 GitHub Pages、Vercel 与 Cloudflare Pages 预设模板。',
    domainDetailsHighlights: [
      { icon: 'fingerprint', title: '统一数字身份', description: '贯穿个人主页、开源文档与独立产品的极简域名标识。' },
      { icon: 'dns', title: '多记录边缘 DNS', description: '完整支持 A、CNAME、MX、TXT、NS 与边缘 302 跳转。' },
      { icon: 'security', title: '风控与防滥用保护', description: '内置保留词校验、黑名单拦截、自动 SSL 与合规审计。' },
      { icon: 'bolt', title: '秒级全球生效', description: '基于全球 Anycast 边缘网络自动推送同步，毫秒响应。' },
    ],
  },
  en: {
    navLinks: [
      { id: 'nav_home', label: 'Home', href: '/en/', enabled: true },
      { id: 'nav_market', label: 'Marketplace', href: '/en/marketplace', enabled: true },
      { id: 'nav_suffix', label: 'Suffixes', href: '/en/suffix/niux-com', enabled: true },
      { id: 'nav_geo', label: 'GEO / SEO', href: '/en/geo-studio', enabled: true },
      { id: 'nav_pricing', label: 'Pricing', href: '/en/pricing', enabled: true },
      { id: 'nav_help', label: 'Help', href: '/en/help', enabled: true },
    ],
    footerLinks: [
      { id: 'foot_home', label: 'Home', href: '/en/', enabled: true },
      { id: 'foot_market', label: 'Marketplace', href: '/en/marketplace', enabled: true },
      { id: 'foot_geo', label: 'GEO / SEO Studio', href: '/en/geo-studio', enabled: true },
      { id: 'foot_help', label: 'Help Center', href: '/en/help', enabled: true },
      { id: 'foot_pricing', label: 'Pricing', href: '/en/pricing', enabled: true },
      { id: 'foot_community', label: 'Community', href: '/en/community', enabled: true },
    ],
    heroTitle: '',
    heroSubtitle: '',
    searchPlaceholder: 'Enter prefix, e.g. alex',
    searchButtonText: 'Check',
    examplePrefixes: ['blog', 'docs', 'studio', 'app'],
    dnsPreviewTitle: 'Live Network Telemetry',
    dnsPreviewLatency: 'Global Anycast Edge · 12ms',
    capabilitiesTitle: 'Core Capabilities',
    capabilities: [
      { id: 'cap_dns', visualType: 'dns', title: 'Multi-Record Edge DNS', description: 'Instant A, CNAME, MX, TXT & NS sync across global edge nodes' },
      { id: 'cap_redirect', visualType: 'redirect', title: 'Edge 302 Redirects', description: 'Forward to GitHub, Notion, or socials via edge routing' },
      { id: 'cap_ssl', visualType: 'ssl', title: 'Auto Edge SSL', description: 'Automatic HTTPS provisioning across global nodes', badge: '12ms' },
      { id: 'cap_quota', visualType: 'quota', title: 'Free Starter Tier', description: 'Start free forever, upgrade anytime for full DNS' },
    ],
    marketplaceTitle: 'Curated Domain Marketplace',
    marketplaceSubtitle: 'Short prefixes and brand zones available for instant checkout or brokerage offers',
    showcaseTitle: 'Live Sites Showcase',
    showcaseSubtitle: 'Explore production sites and developer portfolios powered by our suffixes',
    communityTitle: 'Community Updates',
    communitySubtitle: 'Showcases, DNS deployment guides, and platform releases',
    marketplacePageTitle: 'Domain Marketplace',
    marketplacePageSubtitle: 'Discover short prefixes and curated zones with instant checkout or brokerage offers.',
    pricingPageTitle: 'Unified Domain & GEO Pricing',
    pricingPageSubtitle: 'One transparent membership combining Edge DNS quotas and Global + China GEO/SEO points. Start free forever and scale anytime.',
    communityPageTitle: 'Developer Community',
    communityPageSubtitle: 'Share launches, ask DNS questions, and stay updated with platform releases.',
    domainDetailsTitle: 'Why claim {domain}?',
    domainDetailsSubtitle: 'Get an instant developer identity with global Edge DNS and one-click presets for GitHub Pages, Vercel, and Cloudflare Pages.',
    domainDetailsHighlights: [
      { icon: 'fingerprint', title: 'Unified Identity', description: 'One memorable handle for portfolios, docs, and open-source apps.' },
      { icon: 'dns', title: 'Multi-Record DNS', description: 'Full A, CNAME, MX, TXT, NS & Edge 302 Redirect support.' },
      { icon: 'security', title: 'Abuse & Edge Guard', description: 'Reserved-prefix checks, target blocklists, and Auto SSL.' },
      { icon: 'bolt', title: 'Instant Activation', description: 'Live globally in seconds on our Anycast edge network.' },
    ],
  },
};

export const DEFAULT_PLANS: { free: PlanRights; pro: PlanRights; enterprise: PlanRights } = {
  free: {
    maxDomainsPerUser: 1,
    allowedRecordTypes: ['REDIRECT'],
    supportLevel: 'basic',
    whoisHide: false,
    ddosProtection: false,
    customSubdirectories: false,
    apiEnabled: false,
    allowAcmeTxt: true,
    apiDailyWriteLimit: 30,
    price: 0,
    priceUsd: 0,
    priceCny: 0,
    currency: 'USD',
    billingPeriodZh: '/ 永久免费',
    billingPeriodEn: '/ forever',
    displayNameZh: '免费基础版',
    displayNameEn: 'Starter Free',
    descriptionZh: '适合个人主页、跳转短链与零门槛 GEO 评测体验',
    descriptionEn: 'For personal links, redirects, and free GEO readiness audits',
  },
  pro: {
    maxDomainsPerUser: 20,
    allowedRecordTypes: ['REDIRECT', 'A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS'],
    supportLevel: 'priority',
    whoisHide: true,
    ddosProtection: true,
    customSubdirectories: true,
    apiEnabled: true,
    allowAcmeTxt: true,
    apiDailyWriteLimit: 300,
    price: 9,
    priceUsd: 9,
    priceCny: 39,
    currency: 'USD',
    billingPeriodZh: '/ 月',
    billingPeriodEn: '/ month',
    displayNameZh: '专业版',
    displayNameEn: 'Pro',
    descriptionZh: '适合独立开发者、内容站长与成长型产品团队的全栈解析与 GEO 提排',
    descriptionEn: 'For developers, publishers, and growing teams scaling DNS & AI visibility',
    badgeZh: '最受欢迎',
    badgeEn: 'Recommended',
  },
  enterprise: {
    maxDomainsPerUser: -1,
    allowedRecordTypes: ['REDIRECT', 'A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS'],
    supportLevel: 'priority',
    whoisHide: true,
    ddosProtection: true,
    customSubdirectories: true,
    apiEnabled: true,
    allowAcmeTxt: true,
    apiDailyWriteLimit: 2000,
    price: 39,
    priceUsd: 39,
    priceCny: 199,
    currency: 'USD',
    billingPeriodZh: '/ 月',
    billingPeriodEn: '/ month',
    displayNameZh: '企业旗舰版',
    displayNameEn: 'Enterprise',
    descriptionZh: '面向多站矩阵、品牌出海团队与专业代理机构的无限配额与高额积分',
    descriptionEn: 'Unlimited domains & edge hosting for multi-site matrices and agencies',
    badgeZh: '无限托管',
    badgeEn: 'Unlimited',
  },
};

export const DEFAULT_SECURITY_CONFIG: SecurityRiskConfig = {
  registrationApprovalMode: 'auto',
  reservedPrefixes: [
    'admin', 'api', 'www', 'mail', 'smtp', 'billing', 'pay', 'auth', 'login', 'sso',
    'dashboard', 'console', 'support', 'status', 'security', 'abuse', 'root', 'system',
  ],
  blockedTargets: ['localhost', '127.0.0.1', '0.0.0.0', '169.254.169.254'],
  captcha: {
    enabled: false,
    provider: 'turnstile',
    siteKey: '',
  },
  lifecycle: {
    expiryMode: 'manual_renew',
    freeDefaultDays: 180,
    paidDefaultDays: 365,
    renewWindowDays: 30,
    graceDays: 14,
  },
  contentSafety: {
    dohPrecheckMode: 'family',
    criticalRiskThreshold: 85,
    autoSuspendOnCritical: false,
    aiDailyLimit: 300,
  },
  globalApiDailyWriteBudget: 30000,
};

export const DEFAULT_CONFIG: SystemConfig = {
  authProvider: 'local',
  dataProvider: 'local',
  betterAuth: {
    baseUrl: '',
    enableEmailPassword: true,
    enableGithub: false,
    enableGoogle: false,
    adminEmails: [],
  },
  d1: {
    apiBaseUrl: '',
    databaseId: '',
  },
  plans: DEFAULT_PLANS,
  branding: {
    siteName: 'NiuX',
    logoUrl: '',
    slogan: '注册你的专属多后缀二级域名',
    subSlogan: '支持多后缀自由选择，免费即时开通，提供全球边缘 DNS 解析与毫秒级 302 跳转。',
    copyright: '© 2026 NiuX. 保留所有权利。',
    defaultTheme: 'terminal',
    theme: structuredClone(DEFAULT_NIUX_THEME_SPEC),
  },
  content: DEFAULT_SITE_CONTENT,
  security: DEFAULT_SECURITY_CONFIG,
  geoConfig: DEFAULT_GEO_CONFIG,
  modules: {
    domainSearch: true,
    marketplace: true,
    showcase: true,
    community: true,
    stats: {
      totalRegistered: true,
      totalUsers: true,
      registrationsToday: true,
    },
  },
};

export const DEFAULT_ZONES: DomainListing[] = [
  {
    id: 'zone_niux',
    name: 'niux',
    tld: '.com',
    fullAddress: 'niux.com',
    rootDomain: 'niux.com',
    zonePrefix: '',
    description: '官方主域名后缀，适合个人品牌主页、开源文档与全栈应用，默认跟随全局审核策略。',
    salePrice: 0,
    currency: 'USD',
    category: 'other',
    gradientClass: 'from-blue-500 to-blue-700',
    letter: 'N',
    isPremium: true,
    status: 'available',
    listingType: 'negotiate',
    dnsStatus: 'verified',
    isMarketplaceListed: false,
    allowRegistration: true,
    registrationQuota: 5000,
    cfZoneId: '',
    dnsProvider: 'cloudflare',
    approvalPolicy: 'inherit',
  },
  {
    id: 'zone_dev_niux',
    name: 'dev',
    tld: '.niux.com',
    fullAddress: 'dev.niux.com',
    rootDomain: 'niux.com',
    zonePrefix: 'dev',
    description: '开发者与开源项目专属二级区域，强制自动秒级通过并同步 DNS，适合绑定 GitHub Pages / Vercel。',
    salePrice: 0,
    currency: 'USD',
    category: 'dev',
    gradientClass: 'from-blue-500 to-cyan-500',
    letter: 'D',
    isPremium: false,
    status: 'available',
    listingType: 'buy_now',
    dnsStatus: 'verified',
    isMarketplaceListed: false,
    allowRegistration: true,
    registrationQuota: 2000,
    cfZoneId: '',
    dnsProvider: 'cloudflare',
    approvalPolicy: 'auto',
  },
  {
    id: 'zone_vip_niux',
    name: 'vip',
    tld: '.niux.com',
    fullAddress: 'vip.niux.com',
    rootDomain: 'niux.com',
    zonePrefix: 'vip',
    description: '尊享短后缀区域，面向个人品牌与高质量项目，采用人工审核机制保障域内生态纯净。',
    salePrice: 0,
    currency: 'USD',
    category: 'commerce',
    gradientClass: 'from-gray-700 to-black',
    letter: 'V',
    isPremium: true,
    status: 'available',
    listingType: 'buy_now',
    dnsStatus: 'verified',
    isMarketplaceListed: false,
    allowRegistration: true,
    registrationQuota: 500,
    cfZoneId: '',
    dnsProvider: 'cloudflare',
    approvalPolicy: 'manual',
  },
];

export const SEED_DOMAINS: DomainListing[] = [
  {
    id: 'd1', name: 'ai', tld: '.niux.com', rootDomain: 'niux.com', zonePrefix: 'ai', fullAddress: 'ai.niux.com',
    description: '极短两字母核心前缀，适合 AI 产品、模型接口或实验室首页',
    salePrice: 49, price: 49, currency: 'USD', category: 'dev', gradientClass: 'from-info to-primary',
    letter: 'A', isPremium: true, status: 'available', listingType: 'buy_now', dnsStatus: 'verified',
    isMarketplaceListed: true, allowRegistration: false, registrationQuota: 0,
  },
  {
    id: 'd2', name: 'dev', tld: '.niux.com', rootDomain: 'niux.com', zonePrefix: 'dev', fullAddress: 'dev.niux.com',
    description: '开发者工具、文档站与开放 API 网关的首选极简域名',
    salePrice: 39, price: 39, currency: 'USD', category: 'dev', gradientClass: 'from-success to-primary',
    letter: 'D', isPremium: true, status: 'available', listingType: 'buy_now', dnsStatus: 'verified',
    isMarketplaceListed: true, allowRegistration: false, registrationQuota: 0,
  },
  {
    id: 'd3', name: 'lab', tld: '.niux.com', rootDomain: 'niux.com', zonePrefix: 'lab', fullAddress: 'lab.niux.com',
    description: '独立开发实验室、创新原型与技术 Demo 展示空间',
    salePrice: 29, price: 29, currency: 'USD', category: 'art', gradientClass: 'from-warning to-error',
    letter: 'L', isPremium: true, status: 'available', listingType: 'buy_now', dnsStatus: 'verified',
    isMarketplaceListed: true, allowRegistration: false, registrationQuota: 0,
  },
  {
    id: 'd4', name: 'corp', tld: '.niux.com', rootDomain: 'niux.com', zonePrefix: 'corp', fullAddress: 'corp.niux.com',
    description: '适合团队门户与企业级品牌主页，支持经纪议价沟通',
    salePrice: 0, price: 0, currency: 'USD', category: 'commerce', gradientClass: 'from-gray-700 to-black',
    letter: 'C', isPremium: true, status: 'available', listingType: 'negotiate', dnsStatus: 'verified',
    isMarketplaceListed: true, allowRegistration: false, registrationQuota: 0,
  },
  {
    id: 'd_owned_1', name: 'mycool', tld: '.niux.com', rootDomain: 'niux.com', zonePrefix: 'mycool', fullAddress: 'mycool.niux.com',
    description: '个人技术博客与开源项目导航',
    salePrice: 0, price: 0, currency: 'USD', category: 'other', gradientClass: 'from-gray-600 to-gray-800',
    letter: 'M', isPremium: false, ownerId: 'u_mock_123', status: 'sold', listingType: 'buy_now',
    dnsStatus: 'verified', isMarketplaceListed: false, allowRegistration: false, registrationQuota: 0,
    registeredDate: '2026-01-15', expiryDate: '2027-01-15',
  },
  {
    id: 'd_owned_2', name: 'brand', tld: '.vip.niux.com', rootDomain: 'niux.com', zonePrefix: 'brand', fullAddress: 'brand.vip.niux.com',
    description: '提交人工审核中的 VIP 品牌子域名',
    salePrice: 0, price: 0, currency: 'USD', category: 'commerce', gradientClass: 'from-gray-700 to-black',
    letter: 'B', isPremium: true, ownerId: 'u_mock_123', status: 'sold', listingType: 'buy_now',
    dnsStatus: 'pending', isMarketplaceListed: false, allowRegistration: false, registrationQuota: 0,
    registeredDate: '2026-11-20', expiryDate: '2027-11-20',
  },
];

export const SEED_REGISTRATIONS: DomainRegistrationData[] = [
  {
    id: 'reg_seed_1',
    domainId: 'd_owned_1',
    domainName: 'mycool.niux.com',
    ownerId: 'u_mock_123',
    registeredAt: '2026-01-15T08:00:00.000Z',
    expiresAt: '2027-01-15T08:00:00.000Z',
    registrantName: 'Demo Developer',
    registrantEmail: 'user@niux.com',
    initialRecordType: 'CNAME',
    initialRecordValue: 'niux-official.github.io',
    status: 'active',
    isPaid: false,
    paymentAmount: 0,
  },
  {
    id: 'reg_seed_2',
    domainId: 'd_owned_2',
    domainName: 'brand.vip.niux.com',
    ownerId: 'u_mock_123',
    registeredAt: '2026-11-20T09:30:00.000Z',
    expiresAt: '2027-11-20T09:30:00.000Z',
    registrantName: 'Demo Developer',
    registrantEmail: 'user@niux.com',
    initialRecordType: 'REDIRECT',
    initialRecordValue: 'https://github.com/niux-official',
    status: 'pending_verification',
    isPaid: false,
    paymentAmount: 0,
  },
];

export const SEED_DNS_RECORDS: DnsRecord[] = [
  {
    id: 'rec_seed_1',
    domainId: 'd_owned_1',
    host: '@',
    recordType: 'CNAME',
    value: 'niux-official.github.io',
    ttl: 300,
    proxied: true,
    syncStatus: 'synced',
    isActive: true,
    lastUpdated: '2026-11-20T08:00:00.000Z',
  },
  {
    id: 'rec_seed_2',
    domainId: 'd_owned_1',
    host: 'docs',
    recordType: 'REDIRECT',
    value: 'https://docs.github.com',
    ttl: 300,
    proxied: false,
    syncStatus: 'synced',
    isActive: true,
    lastUpdated: '2026-11-21T10:15:00.000Z',
  },
  {
    id: 'rec_seed_3',
    domainId: 'd_owned_2',
    host: '@',
    recordType: 'REDIRECT',
    value: 'https://github.com/niux-official',
    ttl: 300,
    proxied: false,
    syncStatus: 'paused',
    isActive: false,
    lastUpdated: '2026-11-20T09:30:00.000Z',
  },
];

export const SEED_SHOWCASE: ShowcaseItem[] = [
  {
    id: 's1',
    domain: 'studio.niux.com',
    title: 'Alex 全栈开发者主页',
    description: '基于 Astro 构建的极简个人作品集与开源项目索引，通过 CNAME 接入边缘加速。',
    imageUrl: '/images/showcase-studio.webp',
    ownerId: 'u_1',
    status: 'approved',
    submittedAt: '2026-01-12',
    tags: ['作品集', '开发者'],
  },
  {
    id: 's2',
    domain: 'cloud.niux.com',
    title: 'EdgeMetrics 监控面板',
    description: '实时部署延迟与服务健康度可视化控制台，支持自定义子域名 HTTPS 访问。',
    imageUrl: '/images/showcase-saas.webp',
    ownerId: 'u_2',
    status: 'approved',
    submittedAt: '2026-01-18',
    tags: ['SaaS', '监控'],
  },
  {
    id: 's3',
    domain: 'api.dev.niux.com',
    title: 'OpenDNS 极速查询接口',
    description: '面向开发者的纯 REST API 网关与 Webhook 路由服务。',
    imageUrl: '',
    ownerId: 'u_3',
    status: 'approved',
    submittedAt: '2026-02-02',
    tags: ['API', '工具'],
  },
  {
    id: 's4',
    domain: 'notes.niux.com',
    title: '极简技术笔记花园',
    description: '同步自 Obsidian 的公开知识库与每周工程实践周刊。',
    imageUrl: '',
    ownerId: 'u_4',
    status: 'pending',
    submittedAt: '2026-02-10',
    tags: ['文档', '博客'],
  },
];

export const SEED_POSTS: CommunityPost[] = [
  {
    id: 'p1',
    authorId: 'u_admin_999',
    authorName: 'NiuX 团队',
    title: 'NiuX 全面升级至原生 Astro 边缘 SSR 与多后缀审核体系',
    content: '现已全面支持按后缀独立配置自动生效或人工审核、违规挂起自动停用线上解析与解封一键恢复，并新增开发者接入教程与 /llms.txt 开放索引。',
    category: 'announcement',
    likes: 48,
    commentCount: 6,
    createdAt: '2026-11-22',
    isPinned: true,
  },
  {
    id: 'p2',
    authorId: 'u_2',
    authorName: '林致远',
    title: '如何把 .dev.niux.com 二级域名绑定到 Vercel 项目？',
    content: '在域名解析控制台选择 Vercel 快捷预设，添加一条指向 cname.vercel-dns.com 的 CNAME 记录并关闭代理，1 分钟内即可自动签发 HTTPS 证书。',
    category: 'support',
    likes: 23,
    commentCount: 4,
    createdAt: '2026-11-18',
  },
  {
    id: 'p3',
    authorId: 'u_3',
    authorName: '苏念',
    title: '用 studio.niux.com 上线了我的个人设计作品集',
    content: '从冗长的默认预览域名换成了极简二级域名，发给客户与技术面试官清晰专业很多，欢迎交流体验！',
    category: 'showcase',
    likes: 31,
    commentCount: 8,
    createdAt: '2026-11-14',
  },
];

export const SEED_USERS: User[] = [
  {
    id: 'u_admin_999',
    name: 'Platform Admin',
    email: 'admin@niux.com',
    role: 'admin',
    plan: 'enterprise',
    username: 'admin',
    geoTier: 'enterprise',
    geoCredits: 2500,
    geoPermanentCredits: 500,
    geoLastFreeClaim: '',
  },
  {
    id: 'u_mock_123',
    name: 'Demo Developer',
    email: 'user@niux.com',
    role: 'user',
    plan: 'free',
    username: 'developer',
    geoTier: 'pro',
    geoCredits: 128,
    geoPermanentCredits: 200,
    geoLastFreeClaim: '',
  },
  {
    id: 'u_2',
    name: '林致远',
    email: 'lin@example.dev',
    role: 'user',
    plan: 'pro',
    username: 'linzy',
    geoTier: 'pro',
    geoCredits: 380,
    geoPermanentCredits: 0,
    geoLastFreeClaim: '',
  },
];

// Deterministic realistic GEO/SEO Seed History so Monitoring Dashboard & Before/After Lift Charts work on Day 1
const SEED_MYCOOL_BUNDLE = generateGeoAssetBundle({
  domain: 'mycool.niux.com',
  siteTitle: 'MyCool Dev — 独立开发者技术博客与开源工具集',
  description: '记录全栈工程实践、Astro 边缘架构与开源 CLI 工具，提供完整文档与 FAQ 指南。',
  origin: 'https://mycool.niux.com',
  indexNowKey: 'a9c4f2b81e7d40659f3c2b1a8e7d6c54',
  language: 'zh',
});

export const SEED_GEO_HOSTED_ASSETS: GeoHostedAsset[] = [
  {
    id: 'geo_asset_seed_1',
    domain: 'mycool.niux.com',
    ownerId: 'u_mock_123',
    llmsTxt: SEED_MYCOOL_BUNDLE.llmsTxt,
    llmsFullTxt: SEED_MYCOOL_BUNDLE.llmsFullTxt,
    robotsTxt: SEED_MYCOOL_BUNDLE.robotsTxt,
    schemaJsonLd: SEED_MYCOOL_BUNDLE.schemaJsonLd,
    sitemapXml: SEED_MYCOOL_BUNDLE.sitemapXml,
    indexNowKey: SEED_MYCOOL_BUNDLE.indexNowKey,
    crawlerPolicy: SEED_MYCOOL_BUNDLE.crawlerPolicy,
    isActive: true,
    version: 1,
    publishedAt: '2026-11-22T09:15:00.000Z',
    updatedAt: '2026-11-22T09:15:00.000Z',
  },
];

const SEED_AUDIT_1_BASELINE = evaluateGeoSeoAudit({
  id: 'geo_aud_seed_1',
  ownerId: 'u_mock_123',
  domain: 'mycool.niux.com',
  targetUrl: 'https://mycool.niux.com/',
  isOwnedNiuxDomain: true,
  mode: 'liteAudit',
  html: '<!doctype html><html lang="zh-CN"><head><title>MyCool Blog</title></head><body><h1>MyCool</h1><p>Personal notes and links.</p></body></html>',
  httpStatus: 200,
  ttfbMs: 42,
  robotsTxt: 'User-agent: *\nDisallow: /admin/\nUser-agent: Bytespider\nDisallow: /\nUser-agent: PerplexityBot\nDisallow: /\n',
  llmsTxt: '',
  sitemapXml: '',
  hasIndexNowKey: false,
  hasHostedAssets: false,
  hostedVersion: 0,
  stages: [
    { id: 'stage_connectivity', labelZh: '边缘连通与 TTFB', labelEn: 'Edge Connectivity & TTFB', status: 'passed', httpStatus: 200, latencyMs: 42, detailZh: 'HTTP 200 · 响应 42ms', detailEn: 'HTTP 200 · 42ms' },
    { id: 'stage_tdk', labelZh: 'TDK 与语义标签解析', labelEn: 'TDK & Semantic Parsing', status: 'warning', latencyMs: 5, detailZh: '缺失 Meta Description / Canonical', detailEn: 'Missing description / canonical' },
    { id: 'stage_schema', labelZh: 'Schema.org 实体抽取', labelEn: 'Schema.org Entity Extraction', status: 'warning', latencyMs: 4, detailZh: '未发现 JSON-LD 结构化数据', detailEn: 'No JSON-LD found' },
    { id: 'stage_robots', labelZh: 'AI 爬虫规则 (/robots.txt)', labelEn: 'AI Crawler Policy (/robots.txt)', status: 'warning', httpStatus: 200, latencyMs: 18, detailZh: '拦截了 Bytespider 与 PerplexityBot', detailEn: 'Blocks Bytespider & PerplexityBot' },
    { id: 'stage_llms', labelZh: 'AI 语料索引 (/llms.txt)', labelEn: 'AI Corpus Index (/llms.txt)', status: 'failed', httpStatus: 404, latencyMs: 16, detailZh: '未部署 /llms.txt 标准索引', detailEn: 'Missing /llms.txt' },
    { id: 'stage_sitemap', labelZh: '索引地图与推送协议', labelEn: 'Sitemap & Push Protocol', status: 'warning', httpStatus: 404, latencyMs: 15, detailZh: '缺失 /sitemap.xml', detailEn: 'Missing /sitemap.xml' },
  ],
  creditsSpent: 2,
  createdAt: '2026-11-18T10:00:00.000Z',
});

const SEED_AUDIT_2_MID = evaluateGeoSeoAudit({
  id: 'geo_aud_seed_2',
  ownerId: 'u_mock_123',
  domain: 'mycool.niux.com',
  targetUrl: 'https://mycool.niux.com/',
  isOwnedNiuxDomain: true,
  mode: 'monitorRefresh',
  html: '<!doctype html><html lang="zh-CN"><head><title>MyCool Dev — 独立开发者技术博客与开源工具集</title><meta name="description" content="记录全栈工程实践、Astro 边缘架构与开源 CLI 工具，提供完整文档与 FAQ 指南。" /><link rel="canonical" href="https://mycool.niux.com/" /><meta property="og:title" content="MyCool Dev" /><meta property="og:description" content="独立开发者技术博客与开源工具集" /></head><body><h1>MyCool Dev</h1><h2>核心项目与常见问题</h2><p>深入分享全栈工程实践、边缘计算路由、开源自动化工具以及面向国内外搜索引擎与大模型的站点结构化优化经验。</p></body></html>',
  httpStatus: 200,
  ttfbMs: 28,
  robotsTxt: 'User-agent: *\nAllow: /\n',
  llmsTxt: '',
  sitemapXml: SEED_MYCOOL_BUNDLE.sitemapXml,
  hasIndexNowKey: false,
  hasHostedAssets: false,
  hostedVersion: 0,
  stages: [
    { id: 'stage_connectivity', labelZh: '边缘连通与 TTFB', labelEn: 'Edge Connectivity & TTFB', status: 'passed', httpStatus: 200, latencyMs: 28, detailZh: 'HTTP 200 · 响应 28ms', detailEn: 'HTTP 200 · 28ms' },
    { id: 'stage_tdk', labelZh: 'TDK 与语义标签解析', labelEn: 'TDK & Semantic Parsing', status: 'passed', latencyMs: 5, detailZh: '已补全 Title / Description / OG', detailEn: 'Title / Description / OG complete' },
    { id: 'stage_schema', labelZh: 'Schema.org 实体抽取', labelEn: 'Schema.org Entity Extraction', status: 'warning', latencyMs: 4, detailZh: '尚未部署 JSON-LD 实体', detailEn: 'JSON-LD pending' },
    { id: 'stage_robots', labelZh: 'AI 爬虫规则 (/robots.txt)', labelEn: 'AI Crawler Policy (/robots.txt)', status: 'passed', httpStatus: 200, latencyMs: 14, detailZh: '已放行主流搜索爬虫', detailEn: 'Core crawlers allowed' },
    { id: 'stage_llms', labelZh: 'AI 语料索引 (/llms.txt)', labelEn: 'AI Corpus Index (/llms.txt)', status: 'failed', httpStatus: 404, latencyMs: 13, detailZh: '未部署 /llms.txt', detailEn: 'Missing /llms.txt' },
    { id: 'stage_sitemap', labelZh: '索引地图与推送协议', labelEn: 'Sitemap & Push Protocol', status: 'passed', httpStatus: 200, latencyMs: 12, detailZh: '已检测 sitemap.xml', detailEn: 'Sitemap detected' },
  ],
  creditsSpent: 3,
  createdAt: '2026-11-20T14:30:00.000Z',
});

const SEED_AUDIT_3_VERIFIED = evaluateGeoSeoAudit({
  id: 'geo_aud_seed_3',
  ownerId: 'u_mock_123',
  domain: 'mycool.niux.com',
  targetUrl: 'https://mycool.niux.com/',
  isOwnedNiuxDomain: true,
  mode: 'monitorRefresh',
  html: `<!doctype html><html lang="zh-CN"><head><title>MyCool Dev — 独立开发者技术博客与开源工具集</title><meta name="description" content="记录全栈工程实践、Astro 边缘架构与开源 CLI 工具，提供完整文档与 FAQ 指南。" /><link rel="canonical" href="https://mycool.niux.com/" /><meta property="og:title" content="MyCool Dev" /><meta property="og:description" content="独立开发者技术博客与开源工具集" /><script type="application/ld+json">${SEED_MYCOOL_BUNDLE.schemaJsonLd}</script></head><body><h1>MyCool Dev</h1><h2>常见问题与技术架构</h2><p>记录全栈工程实践、Astro 边缘架构、开源 CLI 工具以及面向 Google、Bing、百度、DeepSeek、ChatGPT、豆包等国内外搜索与 AI 平台的 GEO 优化方案。支持边缘毫秒级响应与自动化站点索引。</p></body></html>`,
  httpStatus: 200,
  ttfbMs: 16,
  robotsTxt: SEED_MYCOOL_BUNDLE.robotsTxt,
  llmsTxt: SEED_MYCOOL_BUNDLE.llmsTxt,
  sitemapXml: SEED_MYCOOL_BUNDLE.sitemapXml,
  hasIndexNowKey: true,
  hasHostedAssets: true,
  hostedVersion: 1,
  stages: [
    { id: 'stage_connectivity', labelZh: '边缘连通与 TTFB', labelEn: 'Edge Connectivity & TTFB', status: 'passed', httpStatus: 200, latencyMs: 16, detailZh: 'HTTP 200 · 响应 16ms', detailEn: 'HTTP 200 · 16ms' },
    { id: 'stage_tdk', labelZh: 'TDK 与语义标签解析', labelEn: 'TDK & Semantic Parsing', status: 'passed', latencyMs: 5, detailZh: 'TDK / OG / Canonical 完整', detailEn: 'TDK / OG / Canonical complete' },
    { id: 'stage_schema', labelZh: 'Schema.org 实体抽取', labelEn: 'Schema.org Entity Extraction', status: 'passed', latencyMs: 4, detailZh: '已识别 WebSite / Organization / FAQPage', detailEn: 'WebSite / Organization / FAQPage ready' },
    { id: 'stage_robots', labelZh: 'AI 爬虫规则 (/robots.txt)', labelEn: 'AI Crawler Policy (/robots.txt)', status: 'passed', httpStatus: 200, latencyMs: 9, detailZh: '站内边缘托管 v1 · 国内外 10 引擎全放行', detailEn: 'Edge hosted v1 · All 10 retrieval bots allowed' },
    { id: 'stage_llms', labelZh: 'AI 语料索引 (/llms.txt)', labelEn: 'AI Corpus Index (/llms.txt)', status: 'passed', httpStatus: 200, latencyMs: 10, detailZh: '边缘节点实时托管 v1', detailEn: 'Edge hosted v1 live' },
    { id: 'stage_sitemap', labelZh: '索引地图与推送协议', labelEn: 'Sitemap & Push Protocol', status: 'passed', httpStatus: 200, latencyMs: 9, detailZh: 'Sitemap + IndexNow 密钥已就绪', detailEn: 'Sitemap + IndexNow ready' },
  ],
  creditsSpent: 3,
  createdAt: '2026-11-24T11:20:00.000Z',
});

export const SEED_GEO_AUDITS: GeoAuditSnapshot[] = [
  SEED_AUDIT_3_VERIFIED,
  SEED_AUDIT_2_MID,
  SEED_AUDIT_1_BASELINE,
];

export const SEED_GEO_PUSH_LOGS: GeoPushLog[] = [
  {
    id: 'geo_push_seed_1',
    ownerId: 'u_mock_123',
    domain: 'mycool.niux.com',
    channel: 'indexnow',
    urlsCount: 3,
    urls: ['https://mycool.niux.com/', 'https://mycool.niux.com/guides', 'https://mycool.niux.com/llms.txt'],
    httpStatus: 200,
    latencyMs: 142,
    status: 'delivered',
    responseSnippet: 'IndexNow accepted 3 URLs for Bing / ChatGPT Search crawl queue.',
    creditsSpent: 2,
    createdAt: '2026-11-23T08:40:00.000Z',
  },
];

export const SEED_GEO_CREDIT_LEDGER: GeoCreditLedgerEntry[] = [
  {
    id: 'geo_led_seed_4',
    userId: 'u_mock_123',
    action: 'monitorRefresh',
    delta: -3,
    balanceAfter: 328,
    bucket: 'monthly',
    domain: 'mycool.niux.com',
    detail: '复测验收 mycool.niux.com（基线 44 -> 最新 95，+51 分）',
    createdAt: '2026-11-24T11:20:00.000Z',
  },
  {
    id: 'geo_led_seed_3',
    userId: 'u_mock_123',
    action: 'pushSubmit',
    delta: -2,
    balanceAfter: 331,
    bucket: 'monthly',
    domain: 'mycool.niux.com',
    detail: 'IndexNow 国际推送 3 条 URL（HTTP 200）',
    createdAt: '2026-11-23T08:40:00.000Z',
  },
  {
    id: 'geo_led_seed_2',
    userId: 'u_mock_123',
    action: 'edgePublish',
    delta: -5,
    balanceAfter: 333,
    bucket: 'monthly',
    domain: 'mycool.niux.com',
    detail: '边缘托管发布 v1（llms.txt / robots.txt / sitemap.xml / Schema）',
    createdAt: '2026-11-22T09:15:00.000Z',
  },
  {
    id: 'geo_led_seed_1',
    userId: 'u_mock_123',
    action: 'pack_purchase',
    delta: 200,
    balanceAfter: 338,
    bucket: 'permanent',
    domain: '',
    detail: '购入「轻量加油包」200 永久积分（$5 USD）',
    createdAt: '2026-11-19T09:00:00.000Z',
  },
];

export const SEED_INQUIRIES: DomainInquiry[] = [
  {
    id: 'inq_seed_1',
    domainName: 'corp.niux.com',
    buyerId: 'u_mock_123',
    buyerName: 'Demo Developer',
    buyerEmail: 'user@niux.com',
    offerAmount: 180,
    message: '计划用于开源组织主门户，期待快速完成交割。',
    status: 'pending',
    createdAt: '2026-11-21T10:00:00.000Z',
  },
];

export const SEED_ORDERS: DomainOrder[] = [
  {
    id: 'ord_seed_1',
    domainName: 'mycool.niux.com',
    buyerId: 'u_mock_123',
    buyerName: 'Demo Developer',
    buyerEmail: 'user@niux.com',
    amount: 0,
    currency: 'USD',
    paymentMethod: 'free_tier',
    orderType: 'domain_purchase',
    status: 'paid',
    createdAt: '2026-01-15T08:00:00.000Z',
  },
];

export const SEED_AUDIT_LOGS: AuditLogEntry[] = [
  {
    id: 'log_seed_1',
    timestamp: '2026-11-22T09:00:00.000Z',
    action: 'System Bootstrap',
    operator: 'system',
    status: 'success',
    details: 'Astro Edge SSR runtime initialized with multi-suffix policy and SEO/GEO endpoints.',
  },
  {
    id: 'log_seed_2',
    timestamp: '2026-11-21T10:15:00.000Z',
    action: 'Sync DNS Record',
    operator: 'user@niux.com',
    status: 'success',
    details: 'Synced CNAME @ -> niux-official.github.io for mycool.niux.com',
  },
];

export const BASE_STATS: MarketStats = {
  totalRegistered: 12450,
  totalUsers: 8240,
  registrationsToday: 156,
  registeredChange: 12,
  usersChange: 8.5,
  activityTrend: 'up',
};

/**
 * 旧版默认浅色蓝主题的指纹（色值见 design/theme-contract.json legacyDefaultLightTheme）。
 * 仅当持久化配置仍等于这套旧默认时才迁移为终端主题；管理员自定义过的主题保持不动。
 */
function isLegacyDefaultLightTheme(theme: ThemeSpecV1): boolean {
  return (
    !theme.preset &&
    theme.mode === 'auto' &&
    theme.radius === '12px' &&
    (theme.color?.primary || '').toUpperCase() === themeContract.legacyDefaultLightTheme.primary.toUpperCase() &&
    (theme.color?.background || '').toUpperCase() === themeContract.legacyDefaultLightTheme.background.toUpperCase()
  );
}

/** 读取历史配置时的主题归一化：缺失/旧默认 → 终端默认；自定义主题原样保留。 */
function normalizeStoredBrandingTheme(raw: unknown): ThemeSpecV1 {
  const normalized = normalizeToThemeSpec(raw);
  if (!normalized || isLegacyDefaultLightTheme(normalized)) {
    return structuredClone(DEFAULT_CONFIG.branding.theme);
  }
  return normalized;
}

export function mergeSystemConfig(incoming?: Partial<SystemConfig> | null): SystemConfig {
  if (!incoming || typeof incoming !== 'object') {
    return structuredClone(DEFAULT_CONFIG);
  }
  const mergeLocale = (
    def: SiteContentConfig['zh'],
    inc?: Partial<SiteContentConfig['zh']>
  ): SiteContentConfig['zh'] => ({
    ...def,
    ...(inc || {}),
    navLinks: Array.isArray(inc?.navLinks) && inc.navLinks.length > 0 ? inc.navLinks : def.navLinks,
    footerLinks: Array.isArray(inc?.footerLinks) && inc.footerLinks.length > 0 ? inc.footerLinks : def.footerLinks,
    capabilities: Array.isArray(inc?.capabilities) && inc.capabilities.length > 0 ? inc.capabilities : def.capabilities,
    examplePrefixes: Array.isArray(inc?.examplePrefixes) && inc.examplePrefixes.length > 0 ? inc.examplePrefixes : def.examplePrefixes,
    domainDetailsHighlights:
      Array.isArray(inc?.domainDetailsHighlights) && inc.domainDetailsHighlights.length > 0
        ? inc.domainDetailsHighlights
        : def.domainDetailsHighlights,
  });

  const stripUndefined = <T extends Record<string, any>>(obj?: Partial<T>): Partial<T> => {
    if (!obj || typeof obj !== 'object') return {};
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined) out[k] = v;
    }
    return out as Partial<T>;
  };

  return {
    ...DEFAULT_CONFIG,
    ...incoming,
    branding: {
      ...DEFAULT_CONFIG.branding,
      ...stripUndefined(incoming.branding),
      // D2: terminal is the only supported theme; normalize legacy stored values on read.
      defaultTheme: 'terminal',
      theme: normalizeStoredBrandingTheme(incoming.branding?.theme),
    },
    betterAuth: {
      ...DEFAULT_CONFIG.betterAuth,
      ...stripUndefined(incoming.betterAuth),
      adminEmails: Array.isArray(incoming.betterAuth?.adminEmails)
        ? incoming.betterAuth.adminEmails
        : [...DEFAULT_CONFIG.betterAuth.adminEmails],
    },
    d1: { ...DEFAULT_CONFIG.d1, ...stripUndefined(incoming.d1) },
    plans: {
      free: { ...DEFAULT_PLANS.free, ...stripUndefined(incoming.plans?.free) },
      pro: { ...DEFAULT_PLANS.pro, ...stripUndefined(incoming.plans?.pro) },
      enterprise: { ...DEFAULT_PLANS.enterprise, ...stripUndefined(incoming.plans?.enterprise) },
    },
    security: {
      registrationApprovalMode:
        incoming.security?.registrationApprovalMode === 'manual' ? 'manual' : 'auto',
      reservedPrefixes: Array.isArray(incoming.security?.reservedPrefixes)
        ? incoming.security.reservedPrefixes
        : [...DEFAULT_SECURITY_CONFIG.reservedPrefixes],
      blockedTargets: Array.isArray(incoming.security?.blockedTargets)
        ? incoming.security.blockedTargets
        : [...DEFAULT_SECURITY_CONFIG.blockedTargets],
      captcha: {
        ...DEFAULT_SECURITY_CONFIG.captcha,
        ...stripUndefined(incoming.security?.captcha),
      },
      lifecycle: {
        ...DEFAULT_SECURITY_CONFIG.lifecycle!,
        ...stripUndefined(incoming.security?.lifecycle),
      },
      contentSafety: {
        ...DEFAULT_SECURITY_CONFIG.contentSafety!,
        ...stripUndefined(incoming.security?.contentSafety),
      },
      globalApiDailyWriteBudget:
        typeof incoming.security?.globalApiDailyWriteBudget === 'number' &&
        Number.isFinite(incoming.security.globalApiDailyWriteBudget)
          ? incoming.security.globalApiDailyWriteBudget
          : DEFAULT_SECURITY_CONFIG.globalApiDailyWriteBudget,
    },
    content: {
      zh: mergeLocale(DEFAULT_SITE_CONTENT.zh, incoming.content?.zh),
      en: mergeLocale(DEFAULT_SITE_CONTENT.en, incoming.content?.en),
    },
    geoConfig: mergeGeoConfig(incoming.geoConfig),
    modules: {
      ...DEFAULT_CONFIG.modules,
      ...(incoming.modules || {}),
      stats: {
        ...DEFAULT_CONFIG.modules.stats,
        ...(incoming.modules?.stats || {}),
      },
    },
  };
}

export function zoneToSlug(fullAddress: string): string {
  return fullAddress.trim().toLowerCase().replace(/^\.+|\.+$/g, '').replace(/\./g, '-');
}

export function splitDomainWithSuffix(
  rawInput: string,
  preferredSuffix?: string,
  configuredSuffixes?: string[]
): { label: string; suffix: string } {
  const lower = rawInput.toLowerCase().trim();
  const fallbackSuffixes = DEFAULT_ZONES.filter((z) => z.allowRegistration).map((z) => `.${z.fullAddress}`);
  const sourceSuffixes = configuredSuffixes === undefined ? fallbackSuffixes : configuredSuffixes;
  const suffixes = Array.from(new Set(
    sourceSuffixes
      .map((item) => {
        const clean = String(item || '').trim().toLowerCase().replace(/^\.+/, '');
        return clean ? `.${clean}` : '';
      })
      .filter(Boolean)
  )).sort((a, b) => b.length - a.length);

  for (const s of suffixes) {
    if (lower.endsWith(s) && lower.length > s.length) {
      return {
        label: lower.slice(0, lower.length - s.length).replace(/\.+$/, ''),
        suffix: s,
      };
    }
  }

  const requested = preferredSuffix
    ? `.${preferredSuffix.trim().toLowerCase().replace(/^\.+/, '')}`
    : '';
  const chosenSuffix = requested && suffixes.includes(requested)
    ? requested
    : suffixes[0] || '';

  if (chosenSuffix && lower.endsWith(chosenSuffix) && lower.length > chosenSuffix.length) {
    return {
      label: lower.slice(0, lower.length - chosenSuffix.length).replace(/\.+$/, ''),
      suffix: chosenSuffix,
    };
  }

  return {
    label: lower.replace(/\.+$/, ''),
    suffix: chosenSuffix,
  };
}

export function resolveEffectiveApprovalPolicy(
  domainOrSuffix: string,
  config?: Pick<SystemConfig, 'security'>,
  zones: DomainListing[] = DEFAULT_ZONES
): { effectiveMode: GlobalApprovalMode; zonePolicy: 'inherit' | 'auto' | 'manual'; matchedZone?: DomainListing } {
  const globalMode: GlobalApprovalMode =
    config?.security?.registrationApprovalMode === 'manual' ? 'manual' : 'auto';
  const sortedZones = [...zones].sort(
    (a, b) => (b.fullAddress?.length || 0) - (a.fullAddress?.length || 0)
  );
  const clean = domainOrSuffix.trim().toLowerCase().replace(/^\.+/, '');

  const matchedZone = sortedZones.find((z) => {
    const zFull = (z.fullAddress || '').trim().toLowerCase().replace(/^\.+/, '');
    return clean === zFull || clean.endsWith(`.${zFull}`);
  });

  const zonePolicy =
    matchedZone?.approvalPolicy === 'auto' || matchedZone?.approvalPolicy === 'manual'
      ? matchedZone.approvalPolicy
      : 'inherit';

  const effectiveMode: GlobalApprovalMode = zonePolicy === 'inherit' ? globalMode : zonePolicy;
  return { effectiveMode, zonePolicy, matchedZone };
}
