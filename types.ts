
export type Role = 'guest' | 'user' | 'admin';
export type Language = 'zh' | 'en';
export type UserPlan = 'free' | 'pro';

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
}

export type RecordType = 'REDIRECT' | 'A' | 'CNAME' | 'MX' | 'TXT' | 'NS';

export interface DomainConfig {
  domainId: string;
  recordType: RecordType;
  value: string; // URL for Redirect, IP for A, Domain for CNAME
  ttl: number; // in seconds
  isActive: boolean;
  lastUpdated: string;
}

export type DnsVerificationStatus = 'verified' | 'pending' | 'failed';
export type ListingType = 'buy_now' | 'negotiate';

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
  volumeTraded: string; 
  avgSalePrice: number;
  registeredChange: number; 
  volumeChange: number; 
  priceTrend: 'stable' | 'up' | 'down';
}

export interface TickerItem {
  id: string;
  type: 'sale' | 'trending' | 'listing';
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

export interface LogtoConfig {
  endpoint: string;
  appId: string;
  appSecret?: string; // Optional, only if using Machine-to-Machine
  redirectUri: string;
}

export interface D1Config {
  apiBaseUrl: string; // The Worker URL that talks to D1
  databaseId: string; // Required for specific API operations or binding reference
  apiKey?: string; // Optional: if using service token
}

// NEW: Rights Configuration
export interface PlanRights {
  maxDomainsPerUser: number; // How many subdomains a user can own (-1 for unlimited)
  allowedRecordTypes: RecordType[]; // Which DNS records can they edit
  supportLevel: 'basic' | 'priority';
}

// NEW: Branding Configuration
export interface BrandingConfig {
  siteName: string;
  logoUrl: string; // Can be empty
  slogan: string;
  subSlogan: string; // The detailed description below slogan
  copyright: string;
}

export interface SystemConfig {
  authProvider: 'local' | 'logto';
  dataProvider: 'local' | 'd1'; 
  logto: LogtoConfig;
  d1: D1Config;
  
  // NEW: Plan & Quota Management
  plans: {
    free: PlanRights;
    pro: PlanRights;
  };
  
  // NEW: Site Branding
  branding: BrandingConfig;

  modules: {
    domainSearch: boolean;
    marketplace: boolean; 
    stats: {
      totalRegistered: boolean;
      volumeTraded: boolean;
      avgPrice: boolean;
    };
  };
}

export type ToastType = 'success' | 'error' | 'info' | 'warning';

export interface ToastMessage {
  id: string;
  type: ToastType;
  message: string;
}

export type ViewType = 'home' | 'marketplace' | 'user-dashboard' | 'admin-dashboard' | 'domain-settings' | 'domain-details' | 'pricing';
