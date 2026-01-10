
import { Category, DomainListing, MarketStats, TickerItem } from "./types";

export const APP_CONFIG = {
  // 应用配置常量 (UI相关)
  defaultCurrency: "$",
  colors: {
    primary: "#137fec",
  }
};

// ==========================================
// [MOCK DATA 区域]
// 当 config.dataProvider = 'local' 时使用以下数据
// ==========================================

// 滚动条数据
export const MOCK_TICKER: TickerItem[] = [
  { id: '1', type: 'sale', text: '刚刚售出:', highlight: 'api.niux.com', meta: '$500', icon: 'local_fire_department', colorClass: 'text-orange-500' },
  { id: '2', type: 'trending', text: '热门趋势:', highlight: 'ai.niux.com', meta: '关注度 +120%', icon: 'trending_up', colorClass: 'text-green-500' },
];

// 市场统计数据
export const MOCK_STATS: MarketStats = {
  totalRegistered: 12450,
  volumeTraded: "$2.5M+",
  avgSalePrice: 340,
  registeredChange: 12,
  volumeChange: 5.4,
  priceTrend: 'stable'
};

// 基础域名列表
const BASE_DOMAINS: DomainListing[] = [
  {
    id: 'd1', name: 'dev', tld: '.niux.com', fullAddress: 'dev.niux.com', description: '开发者工具与API的首选域名', salePrice: 1200, currency: 'USD', category: 'dev', gradientClass: 'from-blue-600 to-purple-600', letter: 'D', isPremium: true, status: 'available', listingType: 'buy_now', isMarketplaceListed: true, allowRegistration: false, registrationQuota: 0
  },
  {
    id: 'd2', name: 'finance', tld: '.niux.com', fullAddress: 'finance.niux.com', description: '适合金融科技与Web3支付项目', salePrice: 3500, currency: 'USD', category: 'finance', gradientClass: 'from-emerald-500 to-teal-700', letter: 'F', isPremium: true, status: 'available', listingType: 'buy_now', isMarketplaceListed: true, allowRegistration: false, registrationQuota: 0
  },
  {
    id: 'd3', name: 'art', tld: '.niux.com', fullAddress: 'art.niux.com', description: '创意与数字艺术作品集', salePrice: 850, currency: 'USD', category: 'art', gradientClass: 'from-orange-500 to-red-600', letter: 'A', isPremium: true, status: 'available', listingType: 'buy_now', isMarketplaceListed: true, allowRegistration: false, registrationQuota: 0
  },
  {
    id: 'd4', name: 'corp', tld: '.niux.com', fullAddress: 'corp.niux.com', description: '高端企业品牌形象', salePrice: 0, currency: 'USD', category: 'commerce', gradientClass: 'from-gray-700 to-black', letter: 'C', isPremium: true, status: 'available', listingType: 'negotiate', isMarketplaceListed: true, allowRegistration: false, registrationQuota: 0
  },
  {
     id: 'd_owned_1', name: 'mycool', tld: '.niux.com', fullAddress: 'mycool.niux.com', description: '我的个人博客', salePrice: 0, currency: 'USD', category: 'other', gradientClass: 'from-gray-600 to-gray-800', letter: 'M', isPremium: false, ownerId: 'u_123', status: 'sold', listingType: 'buy_now', isMarketplaceListed: false, allowRegistration: false, registrationQuota: 0
  }
];

export const MOCK_ALL_DOMAINS = BASE_DOMAINS;
export const MOCK_PREMIUM_DOMAINS = BASE_DOMAINS.filter(d => d.isPremium && d.status === 'available').slice(0, 4);

// 首页分类配置
export const CATEGORIES: Category[] = [
  { id: 'all', labelKey: 'categories', icon: 'apps', colorClass: 'text-gray-500' }, // LabelKey 对应 i18n
  { id: 'finance', labelKey: 'finance', icon: 'token', colorClass: 'text-purple-500' },
  { id: 'dev', labelKey: 'dev', icon: 'terminal', colorClass: 'text-blue-500' },
  { id: 'commerce', labelKey: 'commerce', icon: 'storefront', colorClass: 'text-green-500' },
  { id: 'art', labelKey: 'art', icon: 'palette', colorClass: 'text-pink-500' },
];
