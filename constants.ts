
import { Category, DomainListing, MarketStats, TickerItem, ShowcaseItem, CommunityPost, ThemeDefinition } from "./types";

export const APP_CONFIG = {
  // 应用配置常量 (UI相关)
  defaultCurrency: "$",
};

// Theme Definitions for UI Selectors
export const THEME_PRESETS: ThemeDefinition[] = [
  { id: 'system', label: 'System Auto', type: 'auto', primaryColor: '#9ca3af', bgColor: 'linear-gradient(90deg, #fff 50%, #000 50%)' },
  { id: 'light', label: 'Classic Light', type: 'light', primaryColor: '#137fec', bgColor: '#f6f7f8' },
  { id: 'dark', label: 'Classic Dark', type: 'dark', primaryColor: '#38bdf8', bgColor: '#0a0a0c' },
  { id: 'midnight', label: 'Midnight', type: 'dark', primaryColor: '#8b5cf6', bgColor: '#0f172a' },
  { id: 'forest', label: 'Forest', type: 'dark', primaryColor: '#10b981', bgColor: '#022c22' },
  { id: 'ocean', label: 'Ocean', type: 'light', primaryColor: '#06b6d4', bgColor: '#ecfeff' },
];

// ==========================================
// [MOCK DATA 区域]
// 当 config.dataProvider = 'local' 时使用以下数据
// ==========================================

// 滚动条数据 - 改为注册记录
export const MOCK_TICKER: TickerItem[] = [
  { id: '1', type: 'register', text: 'Alex88 just claimed:', highlight: 'alex.niux.com', meta: '2 mins ago', icon: 'how_to_reg', colorClass: 'text-success' },
  { id: '2', type: 'register', text: 'Satoshi_N registered:', highlight: 'btc.niux.com', meta: '5 mins ago', icon: 'verified', colorClass: 'text-info' },
  { id: '3', type: 'register', text: 'DevTeam claimed:', highlight: 'api.niux.com', meta: '12 mins ago', icon: 'terminal', colorClass: 'text-primary' },
  { id: '4', type: 'register', text: 'Web3Guy registered:', highlight: 'dao.niux.com', meta: '25 mins ago', icon: 'public', colorClass: 'text-warning' },
];

// 市场统计数据 - 改为用户增长指标
export const MOCK_STATS: MarketStats = {
  totalRegistered: 12450,
  totalUsers: 8240,         // Replaces Volume
  registrationsToday: 156,  // Replaces Avg Price
  registeredChange: 12,
  usersChange: 8.5,
  activityTrend: 'up'
};

// 案例展示数据 (Showcase)
export const MOCK_SHOWCASE: ShowcaseItem[] = [
  {
    id: 's1',
    domain: 'alex.niux.com',
    title: 'Alex\'s Web3 Portfolio',
    description: 'A personal portfolio showcasing solidity projects and audits.',
    imageUrl: 'https://images.unsplash.com/photo-1460925895917-afdab827c52f?q=80&w=2426&auto=format&fit=crop',
    ownerId: 'u_1',
    status: 'approved',
    submittedAt: '2023-11-01',
    tags: ['Portfolio', 'Dev']
  },
  {
    id: 's2',
    domain: 'dao.niux.com',
    title: 'Open Governance DAO',
    description: 'Voting portal for the next generation of decentralized apps.',
    imageUrl: 'https://images.unsplash.com/photo-1639762681485-074b7f938ba0?q=80&w=2832&auto=format&fit=crop',
    ownerId: 'u_2',
    status: 'approved',
    submittedAt: '2023-11-05',
    tags: ['DAO', 'Governance']
  },
  {
    id: 's3',
    domain: 'nft.niux.com',
    title: 'Pixel Art Gallery',
    description: 'Exclusive collection of 8-bit generative art.',
    imageUrl: 'https://images.unsplash.com/photo-1620641788421-7a1c342ea42e?q=80&w=2874&auto=format&fit=crop',
    ownerId: 'u_3',
    status: 'pending', // Pending for admin review
    submittedAt: '2023-12-01',
    tags: ['NFT', 'Art']
  }
];

// 社区帖子 Mock 数据
export const MOCK_POSTS: CommunityPost[] = [
  {
    id: 'p1',
    authorId: 'u_admin',
    authorName: 'Niux Team',
    authorAvatar: '',
    title: 'Welcome to Niux Community V2!',
    content: 'We are excited to launch the new community features. Feel free to share your domains and build in public.',
    category: 'announcement',
    likes: 42,
    commentCount: 5,
    createdAt: '2024-01-01',
    isPinned: true
  },
  {
    id: 'p2',
    authorId: 'u_2',
    authorName: 'CryptoDev',
    authorAvatar: 'https://ui-avatars.com/api/?name=CryptoDev&background=random',
    title: 'How to configure IPFS with my subdomain?',
    content: 'I bought ipfs.niux.com and I want to point it to my CID. Any guides available?',
    category: 'support',
    likes: 12,
    commentCount: 3,
    createdAt: '2024-02-15'
  },
  {
    id: 'p3',
    authorId: 'u_3',
    authorName: 'Artist_Anna',
    authorAvatar: 'https://ui-avatars.com/api/?name=Anna&background=pink',
    title: 'Just launched my gallery on art.niux.com',
    content: 'Check out my new generative art collection. Feedback appreciated!',
    category: 'showcase',
    likes: 28,
    commentCount: 8,
    createdAt: '2024-02-18'
  }
];

// 基础域名列表
const BASE_DOMAINS: DomainListing[] = [
  {
    id: 'd1', name: 'dev', tld: '.niux.com', fullAddress: 'dev.niux.com', description: '开发者工具与API的首选域名', salePrice: 1200, currency: 'USD', category: 'dev', gradientClass: 'from-info to-primary', letter: 'D', isPremium: true, status: 'available', listingType: 'buy_now', isMarketplaceListed: true, allowRegistration: false, registrationQuota: 0
  },
  {
    id: 'd2', name: 'finance', tld: '.niux.com', fullAddress: 'finance.niux.com', description: '适合金融科技与Web3支付项目', salePrice: 3500, currency: 'USD', category: 'finance', gradientClass: 'from-success to-primary', letter: 'F', isPremium: true, status: 'available', listingType: 'buy_now', isMarketplaceListed: true, allowRegistration: false, registrationQuota: 0
  },
  {
    id: 'd3', name: 'art', tld: '.niux.com', fullAddress: 'art.niux.com', description: '创意与数字艺术作品集', salePrice: 850, currency: 'USD', category: 'art', gradientClass: 'from-warning to-error', letter: 'A', isPremium: true, status: 'available', listingType: 'buy_now', isMarketplaceListed: true, allowRegistration: false, registrationQuota: 0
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
  { id: 'all', labelKey: 'categories', icon: 'apps', colorClass: 'text-text-muted' }, 
  { id: 'finance', labelKey: 'finance', icon: 'token', colorClass: 'text-primary' },
  { id: 'dev', labelKey: 'dev', icon: 'terminal', colorClass: 'text-info' },
  { id: 'commerce', labelKey: 'commerce', icon: 'storefront', colorClass: 'text-success' },
  { id: 'art', labelKey: 'art', icon: 'palette', colorClass: 'text-warning' },
];
