
import type { ThemeSpecMode, ThemeSpecV1 } from './lib/theme-spec';

export type Role = 'guest' | 'user' | 'admin';
export type Language = 'zh' | 'en';
export type UserPlan = 'free' | 'pro' | 'enterprise';

// Theme: terminal is the single v16 palette; light/dark/system remain readable legacy values.
export type ThemeMode = 'terminal' | 'system' | 'light' | 'dark';

// Aligned with OIDC Standard Claims
export interface User {
  id: string; // sub
  name: string;
  email: string;
  avatar?: string; // picture
  role: Role; // Derived from Custom Claims or Roles
  plan: UserPlan; 
  walletAddress?: string;
  username?: string; // preferred_username
  geoTier?: GeoTierId;
  geoCredits?: number;
  geoPermanentCredits?: number;
  geoLastFreeClaim?: string;
  lastActiveAt?: string;
}

export type RecordType = 'REDIRECT' | 'A' | 'AAAA' | 'CNAME' | 'MX' | 'TXT' | 'NS';
export type DnsProviderType = 'cloudflare' | 'dnspod' | 'alidns';
export type DomainExpiryMode = 'manual_renew' | 'auto_active' | 'never_expire';
export type DohPrecheckMode = 'family' | 'security' | 'off';

export type ApprovalPolicy = 'inherit' | 'auto' | 'manual';
export type GlobalApprovalMode = 'auto' | 'manual';

export interface CaptchaConfig {
  enabled: boolean;
  provider: 'turnstile' | 'hcaptcha';
  siteKey: string;
}

export interface DomainLifecycleConfig {
  expiryMode: DomainExpiryMode;
  freeDefaultDays: number;
  paidDefaultDays: number;
  renewWindowDays: number;
  graceDays: number;
}

export interface ContentSafetyConfig {
  dohPrecheckMode: DohPrecheckMode;
  criticalRiskThreshold: number;
  autoSuspendOnCritical: boolean;
  aiDailyLimit: number;
}

export interface SecurityRiskConfig {
  registrationApprovalMode: GlobalApprovalMode;
  reservedPrefixes: string[];
  blockedTargets: string[];
  captcha: CaptchaConfig;
  lifecycle?: DomainLifecycleConfig;
  contentSafety?: ContentSafetyConfig;
  globalApiDailyWriteBudget?: number;
}

export interface DomainConfig {
  id?: string;
  domainId: string;
  host?: string; // '@' for apex of subdomain, or sub-label like 'www' / '_verify'
  recordType: RecordType;
  value: string; // URL for Redirect, IP for A, Domain for CNAME
  ttl: number; // in seconds (1 = Auto)
  proxied?: boolean; // Only applicable to A and CNAME
  priority?: number; // Applicable to MX
  cfRecordId?: string;
  syncStatus?: 'synced' | 'pending' | 'failed' | 'local' | 'paused';
  lastError?: string;
  isActive: boolean;
  lastUpdated: string;
}

export interface DnsRecord extends DomainConfig {
  id: string;
  host: string;
  proxied: boolean;
  syncStatus: 'synced' | 'pending' | 'failed' | 'local' | 'paused';
}

export interface GlobalDnsRecord extends DnsRecord {
  domainFullAddress: string;
  fqdn: string;
  ownerId: string;
  ownerName: string;
  ownerEmail: string;
  registrationStatus: DomainRegistrationData['status'];
  cfZoneId: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  action: string;
  operator: string;
  status: 'success' | 'warning' | 'error' | 'info';
  details: string;
}

export type InquiryStatus = 'pending' | 'approved' | 'rejected';

export interface DomainInquiry {
  id: string;
  domainName: string;
  buyerId?: string;
  buyerName: string;
  buyerEmail: string;
  offerAmount: number;
  message: string;
  status: InquiryStatus;
  adminNote?: string;
  createdAt: string;
  updatedAt?: string;
}

export type OrderStatus = 'paid' | 'pending' | 'refunded';
export type OrderType = 'domain_purchase' | 'plan_upgrade' | 'brokerage_deal' | 'geo_subscription' | 'geo_credits';

export interface DomainOrder {
  id: string;
  domainName: string;
  buyerId: string;
  buyerName: string;
  buyerEmail: string;
  amount: number;
  currency: string;
  paymentMethod: string;
  orderType: OrderType;
  status: OrderStatus;
  createdAt: string;
}

export type DnsVerificationStatus = 'verified' | 'pending' | 'failed';
export type ListingType = 'buy_now' | 'negotiate';

// Standard WHOIS-like Registration Data
export interface DomainRegistrationData {
  id: string;
  domainId?: string;
  domainName: string; // Immutable
  ownerId: string;    // Immutable
  registeredAt: string; // Immutable
  expiresAt: string;    // Immutable
  
  // Editable Contact Info
  registrantName: string;
  registrantEmail: string;
  registrantOrganization?: string;
  registrantPhone?: string;
  registrantAddress?: string;
  
  // Initial Configuration
  initialRecordType: RecordType;
  initialRecordValue: string;
  
  status: 'active' | 'suspended' | 'pending_verification' | 'expired';
  suspendReason?: string;
  isPaid: boolean;
  paymentAmount: number;
  renewalCount?: number;
  lastRenewedAt?: string;
  graceUntil?: string;
}

export interface DomainListing {
  id: string;
  
  // Zone Identity
  rootDomain?: string; // e.g. "niux.com"
  zonePrefix?: string; // e.g. "vip" or "1". Empty for root.
  fullAddress: string; // Computed: vip.niux.com OR niux.com
  dnsStatus?: DnsVerificationStatus;

  // --- MARKETPLACE SETTINGS (Selling the Zone itself) ---
  isMarketplaceListed: boolean; // Is this zone for sale?
  listingType: ListingType;
  salePrice: number; // Price to buy this zone
  currency: 'USD' | 'ETH';
  logoUrl?: string; 
  description: string;
  category: 'dev' | 'finance' | 'art' | 'commerce' | 'other' | 'gaming' | 'social';
  gradientClass: string; 
  letter: string; 
  isPremium: boolean;
  status?: 'available' | 'sold' | 'reserved'; // Sales status
  
  // --- REGISTRY SETTINGS (Allowing others to register subdomains) ---
  allowRegistration: boolean; // Can users register *.fullAddress?
  // Note: registrationQuota on DomainListing is the "Zone Capacity" (total slots)
  // User limits are now in SystemConfig.plans
  registrationQuota?: number;
  cfZoneId?: string;
  dnsProvider?: DnsProviderType;
  approvalPolicy?: ApprovalPolicy;

  // Metadata
  ownerId?: string; 
  registeredDate?: string; 
  expiryDate?: string; 
  
  // Legacy compatibility (optional)
  name?: string; 
  tld?: string; 
  price?: number; // mapped to salePrice for legacy components
}

export interface MarketStats {
  totalRegistered: number;
  totalUsers: number;        // Replaced volumeTraded
  registrationsToday: number; // Replaced avgSalePrice
  registeredChange: number; 
  usersChange: number; 
  activityTrend: 'up' | 'down' | 'stable';
}

export interface TickerItem {
  id: string;
  type: 'sale' | 'trending' | 'listing' | 'register';
  text: string;
  highlight: string;
  meta: string;
  icon: string;
  colorClass: string; 
}

export interface Category {
  id: string;
  labelKey: string; 
  icon: string;
  colorClass: string;
}

// NEW: Showcase/Ecosystem Item
export type ShowcaseStatus = 'pending' | 'approved' | 'rejected';

export interface ShowcaseItem {
  id: string;
  domain: string; // The niux subdomain
  title: string;
  description: string;
  imageUrl: string; // Screenshot or Banner
  ownerId: string;
  status: ShowcaseStatus;
  submittedAt: string;
  tags: string[];
}

// NEW: Community Models
export type PostCategory = 'general' | 'announcement' | 'support' | 'showcase';

export interface CommunityPost {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatar?: string;
  title: string;
  content: string;
  category: PostCategory;
  likes: number;
  commentCount: number;
  createdAt: string;
  isPinned?: boolean;
}

export interface CommunityComment {
  id: string;
  postId: string;
  authorId: string;
  authorName: string;
  authorAvatar?: string;
  content: string;
  createdAt: string;
}

export interface BetterAuthConfig {
  baseUrl: string;
  enableEmailPassword: boolean;
  enableGithub: boolean;
  enableGoogle: boolean;
  adminEmails: string[];
}

export interface AuthCapabilities {
  provider: 'better-auth' | 'preview';
  ready: boolean;
  d1Bound: boolean;
  emailPasswordEnabled: boolean;
  socialProviders: Array<'github' | 'google'>;
  adminRbacEnabled: boolean;
  basePath: string;
}

export interface D1Config {
  apiBaseUrl: string; // The Worker URL that talks to D1
  databaseId: string; // Required for specific API operations or binding reference
  apiKey?: string; // Optional: if using service token
}

// Plan Rights & Pricing Configuration
export interface PlanRights {
  maxDomainsPerUser: number; // How many subdomains a user can own (-1 for unlimited)
  allowedRecordTypes: RecordType[]; // Which DNS records can they edit
  supportLevel: 'basic' | 'priority';
  whoisHide?: boolean;
  ddosProtection?: boolean;
  customSubdirectories?: boolean;
  apiEnabled?: boolean;
  allowAcmeTxt?: boolean;
  apiDailyWriteLimit?: number;
  price: number; // Legacy/USD baseline alias
  priceUsd?: number;
  priceCny?: number;
  currency: string;
  billingPeriodZh: string;
  billingPeriodEn: string;
  displayNameZh?: string;
  displayNameEn?: string;
  descriptionZh?: string;
  descriptionEn?: string;
  badgeZh?: string;
  badgeEn?: string;
}

// Branding Configuration
export interface BrandingConfig {
  homePicks?: string[];
  siteName: string;
  logoUrl: string; // Can be empty
  slogan: string;
  subSlogan: string;
  copyright: string;
  defaultTheme: ThemeMode;
  theme: ThemeSpecV1;
  primaryColor?: string | null;
  borderRadius?: string | null;
  darkMode?: ThemeSpecMode | null;
}

export type CapabilityVisualType = 'dns' | 'redirect' | 'ssl' | 'quota';

export interface CapabilityItemConfig {
  id: string;
  visualType: CapabilityVisualType;
  title: string;
  description: string;
  badge?: string;
}

export interface SiteNavLink {
  id: string;
  label: string;
  view?: ViewType;
  href?: string;
  enabled: boolean;
}

export interface DomainHighlightConfig {
  icon: string;
  title: string;
  description: string;
}

export interface SiteContentLocale {
  // Navigation & Footer
  navLinks: SiteNavLink[];
  footerLinks: SiteNavLink[];

  // Homepage
  heroTitle: string;
  heroSubtitle: string;
  searchPlaceholder: string;
  searchButtonText: string;
  examplePrefixes: string[];
  dnsPreviewTitle: string;
  dnsPreviewLatency: string;
  capabilitiesTitle: string;
  capabilities: CapabilityItemConfig[];
  marketplaceTitle: string;
  marketplaceSubtitle: string;
  showcaseTitle: string;
  showcaseSubtitle: string;
  communityTitle: string;
  communitySubtitle: string;

  // Sub-pages
  marketplacePageTitle: string;
  marketplacePageSubtitle: string;
  pricingPageTitle: string;
  pricingPageSubtitle: string;
  communityPageTitle: string;
  communityPageSubtitle: string;
  domainDetailsTitle: string;
  domainDetailsSubtitle: string;
  domainDetailsHighlights: DomainHighlightConfig[];
}

export type HomepageContentLocale = SiteContentLocale;

export interface SiteContentConfig {
  zh: SiteContentLocale;
  en: SiteContentLocale;
}

export interface SystemConfig {
  authProvider: 'local' | 'better-auth';
  dataProvider: 'local' | 'd1';
  betterAuth: BetterAuthConfig;
  d1: D1Config;
  
  // Unified 3-Tier Membership Plan & Quota Management
  plans: {
    free: PlanRights;
    pro: PlanRights;
    enterprise: PlanRights;
  };
  
  // NEW: Site Branding
  branding: BrandingConfig;

  // NEW: Admin-Editable Storefront Content CMS (Bilingual)
  content: SiteContentConfig;

  // NEW: Security, Anti-Abuse & Registration Policy Config
  security: SecurityRiskConfig;

  // NEW: Config-Driven GEO / SEO Value-Added Service & Points Economy
  geoConfig: GeoServiceConfig;

  modules: {
    domainSearch: boolean;
    marketplace: boolean; 
    showcase: boolean; // NEW: Enable/Disable Showcase section
    community: boolean; // NEW: Community Module
    stats: {
      totalRegistered: boolean;
      totalUsers: boolean;
      registrationsToday: boolean;
    };
  };
}

// ==========================================
// GEO & SEO Platform Value-Added Service
// ==========================================

export type GeoTierId = 'free' | 'pro' | 'enterprise';

export type GeoActionKey =
  | 'liteAudit'
  | 'deepAudit'
  | 'monitorRefresh'
  | 'assetGenerate'
  | 'edgePublish'
  | 'pushSubmit'
  | 'citationCheck';

export type GeoPushChannel = 'indexnow' | 'sitemap' | 'baidu';

export type GeoDimensionKey =
  | 'technicalSeo'
  | 'aiCorpus'
  | 'entitySchema'
  | 'crawlerAccess'
  | 'indexPush';

export type GeoHostedDeliveryStatus = 'live_verified' | 'dns_bypassed' | 'not_hosted';

export interface GeoActionCosts {
  liteAudit: number;
  deepAudit: number;
  monitorRefresh: number;
  assetGenerate: number;
  edgePublish: number;
  pushSubmit: number;
  citationCheck: number;
}

export interface GeoTierConfig {
  id: GeoTierId;
  nameZh: string;
  nameEn: string;
  badgeZh?: string;
  badgeEn?: string;
  priceMonthly: number; // USD alias for backward compatibility
  priceUsd: number;
  priceCny: number;
  currency: string;
  monthlyPointsGrant: number;
  maxHostedDomains: number; // -1 = unlimited, 0 = none
  allowIndexNow: boolean;
  allowBaiduPush: boolean;
  allowDeepAudit: boolean;
  allowMonitoring: boolean;
  allowExport: boolean;
  descriptionZh: string;
  descriptionEn: string;
}

export interface GeoCreditPackConfig {
  id: string;
  nameZh: string;
  nameEn: string;
  points: number;
  price: number; // USD alias for backward compatibility
  priceUsd: number;
  priceCny: number;
  currency: string;
  badgeZh?: string;
  badgeEn?: string;
}

export interface GeoProbeLimits {
  timeoutMs: number;
  maxBodyBytes: number;
  maxRedirects: number;
}

export interface GeoServiceConfig {
  enabled: boolean;
  freeSignupBonus: number;
  freeMonthlyGrant: number;
  freeBalanceCap: number;
  actionCosts: GeoActionCosts;
  tiers: Record<GeoTierId, GeoTierConfig>;
  creditPacks: GeoCreditPackConfig[];
  probeLimits: GeoProbeLimits;
}

export interface UserGeoWallet {
  userId: string;
  tier: GeoTierId;
  monthlyPoints: number;
  permanentPoints: number;
  totalPoints: number;
  lastFreeClaim: string;
  canClaimFreeThisMonth: boolean;
  freeMonthlyGrant: number;
  freeBalanceCap: number;
  hostedDomainsCount: number;
  maxHostedDomains: number;
}

export interface GeoProbeStage {
  id: string;
  labelZh: string;
  labelEn: string;
  status: 'passed' | 'warning' | 'failed' | 'skipped';
  httpStatus?: number;
  latencyMs: number;
  detailZh: string;
  detailEn: string;
}

export interface GeoEngineStatus {
  engineId: string;
  region: 'global' | 'domestic';
  nameZh: string;
  nameEn: string;
  crawlerBot: string;
  status: 'ready' | 'partial' | 'blocked';
  crawlerAllowed: boolean;
  optionalLlmsTxtAvailable: boolean;
  schemaReady: boolean;
  pushSupported: boolean;
  score: number;
  hintZh: string;
  hintEn: string;
}

export interface GeoAuditIssue {
  id: string;
  category: 'geo' | 'seo';
  dimension: GeoDimensionKey;
  severity: 'critical' | 'warning' | 'passed';
  impactPoints: number;
  titleZh: string;
  titleEn: string;
  detailZh: string;
  detailEn: string;
  fixActionZh: string;
  fixActionEn: string;
  fixTab?: 'assets' | 'push' | 'evaluate';
  fixAssetKey?: 'llms' | 'robots' | 'schema' | 'sitemap';
}

export interface GeoDeepPageCheck {
  url: string;
  finalUrl?: string;
  path: string;
  httpStatus: number;
  latencyMs: number;
  title: string;
  description: string;
  duplicateTitle: boolean;
  duplicateDescription: boolean;
  isJsShell: boolean;
  noindex?: boolean;
  canonicalMismatch?: boolean;
  wordCount: number;
  schemaTypes: string[];
}

export interface GeoPathCoverage {
  candidates: number;
  checked: number;
  blocked: number;
  bots: string[];
  examples: Array<{ path: string; bots: string[] }>;
  limitedBy?: 'robots' | 'budget' | 'sample';
}

export interface GeoLlmsLinkCheck {
  url: string;
  title: string;
  httpStatus: number;
  ok: boolean;
  latencyMs: number;
}

export interface GeoDeepAuditReport {
  pathCoverage?: GeoPathCoverage;
  pagesChecked: GeoDeepPageCheck[];
  llmsLinksChecked: GeoLlmsLinkCheck[];
  deadLlmsLinksCount: number;
  schemaMissingFields: string[];
  aiRewrittenTldr?: string;
  suggestedBlindQueries: string[];
  aiEnhanced: boolean;
  aiProviderNote?: string;
  subrequestsUsed: number;
  elapsedMs: number;
}

export type GeoCitationPromptType = 'neutral_category' | 'branded_control';

export interface GeoCitationUrlItem {
  url: string;
  source?: 'grounding' | 'grounding_title' | 'inline';
  title?: string;
  host?: string;
  isOwnedDomain?: boolean;
}

export interface GeoCitationCompetitorItem {
  domain: string;
  count: number;
}

export interface GeoCitationCheckRecord {
  id: string;
  ownerId: string;
  domain: string;
  brandName: string;
  queryText: string;
  promptType: GeoCitationPromptType;
  modelUsed: string;
  mentioned: boolean;
  mentionRank: number | null;
  domainCited: boolean;
  citedUrls: GeoCitationUrlItem[];
  competitorDomains: GeoCitationCompetitorItem[];
  answerExcerpt: string;
  creditsSpent: number;
  latencyMs: number;
  createdAt: string;
}

export interface GeoAuditSnapshot {
  id: string;
  /** Missing on historical snapshots whose scoring rules cannot be established. */
  scoringVersion?: number;
  ownerId: string;
  domain: string;
  targetUrl: string;
  isOwnedNiuxDomain: boolean;
  mode: 'liteAudit' | 'deepAudit' | 'monitorRefresh';
  overallScore: number;
  geoScore: number;
  seoScore: number;
  grade: 'A+' | 'A' | 'B' | 'C' | 'D';
  dimensionScores: Record<GeoDimensionKey, number>;
  engines: GeoEngineStatus[];
  issues: GeoAuditIssue[];
  stages: GeoProbeStage[];
  hostedDeliveryStatus?: GeoHostedDeliveryStatus;
  gateCapsApplied?: string[];
  deepReport?: GeoDeepAuditReport;
  signals: {
    title: string;
    description: string;
    canonical: string;
    fetchedUrl?: string;
    lang: string;
    h1Count: number;
    h2Count: number;
    wordCount: number;
    schemaTypes: string[];
    hasRobotsTxt: boolean;
    hasSitemapDeclaration?: boolean;
    hasLlmsTxt: boolean;
    hasSitemapXml: boolean;
    hasHostedAssets: boolean;
    hostedVersion: number;
    ttfbMs: number;
    httpStatus: number;
    isJsShell?: boolean;
    noindexDetected?: boolean;
    canonicalMismatch?: boolean;
    citabilityScore?: number;
    factDataCount?: number;
    hasFreshnessSignal?: boolean;
    hasAuthorSignal?: boolean;
    llmsLinkCount?: number;
    hasOptionalSection?: boolean;
  };
  creditsSpent: number;
  createdAt: string;
}

export interface GeoHostedAsset {
  id: string;
  domain: string;
  ownerId: string;
  llmsTxt: string;
  llmsFullTxt: string;
  robotsTxt: string;
  schemaJsonLd: string;
  sitemapXml: string;
  indexNowKey: string;
  crawlerPolicy: Record<string, boolean>;
  isActive: boolean;
  version: number;
  publishedAt: string;
  updatedAt: string;
}

export interface GeoPushLog {
  id: string;
  ownerId: string;
  domain: string;
  channel: GeoPushChannel;
  urlsCount: number;
  urls: string[];
  httpStatus: number;
  latencyMs: number;
  status: 'delivered' | 'accepted_sandbox' | 'failed';
  responseSnippet: string;
  creditsSpent: number;
  createdAt: string;
}

export interface GeoCreditLedgerEntry {
  id: string;
  userId: string;
  action: GeoActionKey | 'signup_bonus' | 'free_monthly_claim' | 'tier_upgrade' | 'pack_purchase' | 'admin_adjust' | 'credit_refund';
  delta: number;
  balanceAfter: number;
  bucket: 'monthly' | 'permanent' | 'mixed';
  domain?: string;
  detail: string;
  createdAt: string;
}

export interface GeoLiftSimulation {
  currentScore: number;
  projectedScore: number;
  scoreGain: number;
  currentGeoScore: number;
  projectedGeoScore: number;
  currentSeoScore: number;
  projectedSeoScore: number;
  currentReadyEngines: number;
  projectedReadyEngines: number;
  totalEngines: number;
  selectedIssueIds: string[];
  dimensionBefore: Record<GeoDimensionKey, number>;
  dimensionAfter: Record<GeoDimensionKey, number>;
}

export interface GeoDomainComparison {
  domain: string;
  baselineAuditId: string;
  latestAuditId: string;
  baselineScore: number;
  latestScore: number;
  scoreDelta: number;
  geoDelta: number;
  seoDelta: number;
  baselineReadyEngines: number;
  latestReadyEngines: number;
  dimensionDeltas: Record<GeoDimensionKey, { before: number; after: number; delta: number }>;
  flippedEngines: Array<{
    engineId: string;
    region: 'global' | 'domestic';
    nameZh: string;
    nameEn: string;
    before: 'ready' | 'partial' | 'blocked';
    after: 'ready' | 'partial' | 'blocked';
  }>;
}

export interface GeoProject {
  id: string;
  ownerId: string;
  domain: string;
  targetUrl: string;
  label: string;
  createdAt: string;
  updatedAt: string;
}

export interface UnifiedGeoProject {
  domain: string;
  targetUrl: string;
  label: string;
  source: 'internal' | 'external';
  projectId?: string;
  isOwnedNiuxDomain: boolean;
  auditCount: number;
  latestScore: number | null;
  baselineScore: number | null;
  scoreDelta: number;
  geoScore: number | null;
  seoScore: number | null;
  grade: string | null;
  readyEngines: number;
  totalEngines: number;
  hostedVersion: number;
  lastAuditedAt: string | null;
  createdAt?: string;
}

export type ToastType = 'success' | 'error' | 'info' | 'warning';

export interface ToastMessage {
  id: string;
  type: ToastType;
  message: string;
}

export type BandAuthLoginMode = 'headless' | 'oidc';
export type BandAuthTransportMode = 'auto' | 'proxy' | 'direct';

export interface BandAuthPublicConfig {
  configured: boolean;
  issuer: string;
  clientId: string;
  canonicalOrigin: string;
  loginMode: BandAuthLoginMode;
  transportMode: BandAuthTransportMode;
  effectiveTransport: 'proxy' | 'direct';
  apiBaseUrl: string;
  hasClientSecret: boolean;
  adminSubsCount: number;
  redirectUri: string;
  backchannelLogoutUri: string;
  postLogoutRedirectUri: string;
  customLoginUrl: string;
  allowedCorsOrigins: string;
}

export interface BandAuthSelfCheckResult {
  ok: boolean;
  issuer: string;
  discoveryOk: boolean;
  jwksOk: boolean;
  algorithms: string[];
  keyIds: string[];
  authorizationEndpoint?: string;
  tokenEndpoint?: string;
  endSessionEndpoint?: string;
  error?: string;
  checkedAt: string;
}

export interface BandFeedPublicConfig {
  configured: boolean;
  hasServiceBinding: boolean;
  baseUrl: string;
  siteId: string;
  hasToken: boolean;
  tokenMasked: string;
  hasWebhookSecret: boolean;
  webhookUrl: string;
  aiEnabled: boolean;
}

export interface BandFeedSelfCheckResult {
  ok: boolean;
  via: 'service_binding' | 'https' | 'unconfigured';
  platformVersion?: string;
  tenant?: string;
  siteId?: string;
  scopes?: string[];
  quota?: {
    dailyLimit?: number;
    dailyUsed?: number;
    remaining?: number;
  };
  sourcesCount?: number;
  warnings?: string[];
  error?: string;
  checkedAt: string;
}

export interface ZoneDnsCredentialPublic {
  domainId: string;
  provider: DnsProviderType;
  upstreamZone: string;
  hasCredential: boolean;
  keyHint: string;
  updatedAt?: string;
}

export type SafetyVerdict = 'clean' | 'suspicious' | 'malicious' | 'dangling' | 'unreachable';
export type SafetyActionTaken = 'none' | 'flagged' | 'auto_suspended' | 'whitelisted';

export interface DomainSafetyScan {
  id: string;
  domainId: string;
  domainName: string;
  registrationId?: string;
  httpStatus: number;
  finalUrl: string;
  redirectHops: number;
  contentHash: string;
  verdict: SafetyVerdict;
  category: string;
  riskScore: number;
  signals: string[];
  aiProvider: string;
  evidence: string;
  actionTaken: SafetyActionTaken;
  scannedAt: string;
}

export type AbuseReasonCategory = 'phishing' | 'malware' | 'gambling_adult' | 'impersonation' | 'other';
export type AbuseReportStatus = 'open' | 'investigating' | 'resolved_suspended' | 'dismissed';

export interface AbuseReport {
  id: string;
  domainName: string;
  reasonCategory: AbuseReasonCategory;
  evidenceUrl?: string;
  description: string;
  reporterEmail?: string;
  status: AbuseReportStatus;
  resolutionNote?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface UserApiKeyRecord {
  id: string;
  userId: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  lastUsedAt?: string | null;
  expiresAt?: string | null;
  revokedAt?: string | null;
  createdAt: string;
}

export type ViewType = 'home' | 'marketplace' | 'user-dashboard' | 'admin-dashboard' | 'domain-settings' | 'domain-details' | 'domain-registration' | 'pricing' | 'community' | 'geo-studio';
