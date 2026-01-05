
import { Category, DomainListing, MarketStats, TickerItem } from "./types";

export const APP_CONFIG = {
  // Name is now handled via i18n, but keys remain here for ref if needed
  defaultCurrency: "$",
  colors: {
    primary: "#137fec",
  }
};

// --- MOCK DATA ---

export const MOCK_TICKER: TickerItem[] = [
  { id: '1', type: 'sale', text: 'Just sold:', highlight: 'api.niux.com', meta: '$500', icon: 'local_fire_department', colorClass: 'text-orange-500' },
  { id: '2', type: 'trending', text: 'Trending:', highlight: 'ai.niux.com', meta: '+120%', icon: 'trending_up', colorClass: 'text-green-500' },
];

export const MOCK_STATS: MarketStats = {
  totalRegistered: 12450,
  volumeTraded: "$2.5M+",
  avgSalePrice: 340,
  registeredChange: 12,
  volumeChange: 5.4,
  priceTrend: 'stable'
};

const BASE_DOMAINS: DomainListing[] = [
  {
    id: 'd1', name: 'dev', tld: '.niux.com', fullAddress: 'dev.niux.com', description: 'Perfect for developer tools', salePrice: 1200, currency: 'USD', category: 'dev', gradientClass: 'from-blue-600 to-purple-600', letter: 'D', isPremium: true, status: 'available', listingType: 'buy_now', isMarketplaceListed: true, allowRegistration: false, registrationQuota: 0
  },
  {
    id: 'd2', name: 'finance', tld: '.niux.com', fullAddress: 'finance.niux.com', description: 'Ideal for fintech startups', salePrice: 3500, currency: 'USD', category: 'finance', gradientClass: 'from-emerald-500 to-teal-700', letter: 'F', isPremium: true, status: 'available', listingType: 'buy_now', isMarketplaceListed: true, allowRegistration: false, registrationQuota: 0
  },
  {
    id: 'd3', name: 'art', tld: '.niux.com', fullAddress: 'art.niux.com', description: 'Creative portfolio domain', salePrice: 850, currency: 'USD', category: 'art', gradientClass: 'from-orange-500 to-red-600', letter: 'A', isPremium: true, status: 'available', listingType: 'buy_now', isMarketplaceListed: true, allowRegistration: false, registrationQuota: 0
  },
  {
    id: 'd4', name: 'corp', tld: '.niux.com', fullAddress: 'corp.niux.com', description: 'High value corporate identity', salePrice: 0, currency: 'USD', category: 'commerce', gradientClass: 'from-gray-700 to-black', letter: 'C', isPremium: true, status: 'available', listingType: 'negotiate', isMarketplaceListed: true, allowRegistration: false, registrationQuota: 0
  },
  {
     id: 'd_owned_1', name: 'mycool', tld: '.niux.com', fullAddress: 'mycool.niux.com', description: 'My personal blog', salePrice: 0, currency: 'USD', category: 'other', gradientClass: 'from-gray-600 to-gray-800', letter: 'M', isPremium: false, ownerId: 'u_123', status: 'sold', listingType: 'buy_now', isMarketplaceListed: false, allowRegistration: false, registrationQuota: 0
  }
];

export const MOCK_ALL_DOMAINS = BASE_DOMAINS;
export const MOCK_PREMIUM_DOMAINS = BASE_DOMAINS.filter(d => d.isPremium && d.status === 'available').slice(0, 4);

export const CATEGORIES: Category[] = [
  { id: 'all', labelKey: 'categories', icon: 'apps', colorClass: 'text-gray-500' }, // Label handled dynamically
  { id: 'finance', labelKey: 'finance', icon: 'token', colorClass: 'text-purple-500' },
  { id: 'dev', labelKey: 'dev', icon: 'terminal', colorClass: 'text-blue-500' },
  { id: 'commerce', labelKey: 'commerce', icon: 'storefront', colorClass: 'text-green-500' },
  { id: 'art', labelKey: 'art', icon: 'palette', colorClass: 'text-pink-500' },
];
