
export type Role = 'guest' | 'user' | 'admin';
export type Language = 'zh' | 'en';
export type UserPlan = 'free' | 'pro';

// Updated Theme Types
export type ThemeMode = 'system' | 'light' | 'dark' | 'midnight' | 'forest' | 'ocean';

export interface ThemeDefinition {
  id: ThemeMode;
  label: string;
  type: 'light' | 'dark' | 'auto';
  primaryColor: string; // Hex for preview
  bgColor: string; // Hex for preview
}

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

// Standard WHOIS-like Registration Data
export interface DomainRegistrationData {
  id: string;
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
  
  status: 'active' | 'suspended' | 'pending_verification';
  isPaid: boolean;
  paymentAmount: number;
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
  defaultTheme: ThemeMode; // NEW: Default theme setting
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
    showcase: boolean; // NEW: Enable/Disable Showcase section
    community: boolean; // NEW: Community Module
    stats: {
      totalRegistered: boolean;
      totalUsers: boolean;
      registrationsToday: boolean;
    };
  };
}

export type ToastType = 'success' | 'error' | 'info' | 'warning';

export interface ToastMessage {
  id: string;
  type: ToastType;
  message: string;
}

export type ViewType = 'home' | 'marketplace' | 'user-dashboard' | 'admin-dashboard' | 'domain-settings' | 'domain-details' | 'domain-registration' | 'pricing' | 'community';
