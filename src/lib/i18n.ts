import type { Language, ViewType } from '../types';

export function detectLangFromPath(pathname: string): Language {
  return pathname === '/en' || pathname.startsWith('/en/') ? 'en' : 'zh';
}

export function localizedPath(path: string, lang: Language): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  // Protected app routes stay language-agnostic on root path
  if (
    normalized.startsWith('/admin') ||
    normalized.startsWith('/dashboard') ||
    normalized.startsWith('/settings') ||
    normalized.startsWith('/register') ||
    normalized.startsWith('/api/')
  ) {
    return normalized;
  }

  const withoutEn = normalized === '/en'
    ? '/'
    : normalized.startsWith('/en/')
    ? normalized.slice(3) || '/'
    : normalized;

  if (lang === 'en') {
    return withoutEn === '/' ? '/en/' : `/en${withoutEn}`;
  }
  return withoutEn;
}

export function switchLangPath(currentPathname: string, targetLang: Language): string {
  return localizedPath(currentPathname, targetLang);
}

export interface LocalizedPriceInput {
  priceCny?: number;
  priceUsd?: number;
  priceMonthly?: number;
  price?: number;
}

export interface ResolvedLocalePrice {
  amount: number;
  currency: 'CNY' | 'USD';
  symbol: '¥' | '$';
  formatted: string;
}

export function getLocaleCurrency(lang: Language): { code: 'CNY' | 'USD'; symbol: '¥' | '$' } {
  return lang === 'zh' ? { code: 'CNY', symbol: '¥' } : { code: 'USD', symbol: '$' };
}

export function resolveLocalizedPrice(
  item: LocalizedPriceInput | null | undefined,
  lang: Language
): ResolvedLocalePrice {
  const { code, symbol } = getLocaleCurrency(lang);
  const usdFallback = Number.isFinite(Number(item?.priceUsd))
    ? Number(item?.priceUsd)
    : Number.isFinite(Number(item?.priceMonthly))
    ? Number(item?.priceMonthly)
    : Number.isFinite(Number(item?.price))
    ? Number(item?.price)
    : 0;
  const cnyFallback = Number.isFinite(Number(item?.priceCny))
    ? Number(item?.priceCny)
    : usdFallback === 0
    ? 0
    : Math.round(usdFallback * 7);

  const raw = lang === 'zh' ? cnyFallback : usdFallback;
  const amount = Math.max(0, Math.round(raw * 100) / 100);
  const numStr = Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
  return {
    amount,
    currency: code,
    symbol,
    formatted: `${symbol}${numStr}`,
  };
}

export function formatLocalizedPrice(
  item: LocalizedPriceInput | null | undefined,
  lang: Language,
  opts?: { freeLabel?: boolean; period?: boolean }
): string {
  const resolved = resolveLocalizedPrice(item, lang);
  if (opts?.freeLabel && resolved.amount === 0) {
    return lang === 'zh' ? '免费' : 'Free';
  }
  if (opts?.period) {
    return lang === 'zh' ? `${resolved.formatted} / 月` : `${resolved.formatted} / mo`;
  }
  return resolved.formatted;
}

export function viewToPath(view: ViewType | undefined, lang: Language): string {
  switch (view) {
    case 'marketplace':
      return localizedPath('/marketplace', lang);
    case 'pricing':
      return localizedPath('/pricing', lang);
    case 'community':
      return localizedPath('/community', lang);
    case 'user-dashboard':
      return '/dashboard';
    case 'admin-dashboard':
      return '/admin';
    case 'home':
    default:
      return localizedPath('/', lang);
  }
}

export const UI_STRINGS = {
  zh: {
    siteTagline: '多后缀二级域名与边缘 DNS 平台',
    login: '登录',
    logout: '退出登录',
    myDomains: '我的域名',
    adminPanel: '管理后台',
    switchRole: '切换预览身份',
    viewAll: '查看全部',
    registerNow: '立即免费开通',
    buyNow: '立即购买',
    makeOffer: '发起经纪报价',
    available: '可注册',
    taken: '已被注册',
    manualReview: '需人工审核',
    instantSync: '即时生效',
    free: '免费',
    perYear: '/ 年',
    loading: '加载中...',
    noResults: '暂无符合条件的数据',
    categories: {
      all: '全部',
      dev: '开发者',
      finance: '金融',
      commerce: '商业',
      art: '创意',
      other: '其他',
      gaming: '游戏',
      social: '社交',
    } as Record<string, string>,
  },
  en: {
    siteTagline: 'Multi-Suffix Subdomain & Edge DNS Platform',
    login: 'Sign In',
    logout: 'Sign Out',
    myDomains: 'My Domains',
    adminPanel: 'Admin Console',
    switchRole: 'Switch Preview Role',
    viewAll: 'View All',
    registerNow: 'Claim Free Now',
    buyNow: 'Buy Now',
    makeOffer: 'Make an Offer',
    available: 'Available',
    taken: 'Taken',
    manualReview: 'Manual Review',
    instantSync: 'Instant Sync',
    free: 'Free',
    perYear: '/ yr',
    loading: 'Loading...',
    noResults: 'No matching items found',
    categories: {
      all: 'All',
      dev: 'Developer',
      finance: 'Finance',
      commerce: 'Commerce',
      art: 'Creative',
      other: 'Other',
      gaming: 'Gaming',
      social: 'Social',
    } as Record<string, string>,
  },
};
