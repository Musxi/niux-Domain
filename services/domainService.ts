
import { DomainListing, MarketStats, TickerItem, DomainConfig, SystemConfig, DnsVerificationStatus } from "../types";
import { MOCK_PREMIUM_DOMAINS, MOCK_ALL_DOMAINS, MOCK_STATS, MOCK_TICKER } from "../constants";

/**
 * DomainService
 * 
 * Now supports Hybrid Mode:
 * 1. Local Mock Data (default)
 * 2. Remote D1 API (when config.dataProvider === 'd1')
 */

// Helper to determine URL
const getApiUrl = (config?: SystemConfig, path: string = '') => {
  if (!config) return '';
  // If apiBaseUrl is empty, assume relative path (Pages Functions)
  const base = config.d1.apiBaseUrl || ''; 
  // Remove trailing slash if present
  const cleanBase = base.endsWith('/') ? base.slice(0, -1) : base;
  return `${cleanBase}/api${path}`;
};

export const DomainService = {
  getPremiumListings: async (config?: SystemConfig): Promise<DomainListing[]> => {
    if (config?.dataProvider === 'd1') {
      try {
        const res = await fetch(`${getApiUrl(config, '/domains?type=premium')}`);
        if (!res.ok) throw new Error('API Error');
        return await res.json();
      } catch (e) {
        console.error("Failed to fetch from D1, falling back to mock", e);
      }
    }
    
    // Fallback / Local
    await new Promise(resolve => setTimeout(resolve, 300));
    return MOCK_PREMIUM_DOMAINS;
  },

  getAllListings: async (config?: SystemConfig): Promise<DomainListing[]> => {
    if (config?.dataProvider === 'd1') {
      try {
         const res = await fetch(`${getApiUrl(config, '/domains')}`);
         return await res.json();
      } catch (e) { console.error(e); }
    }
    await new Promise(resolve => setTimeout(resolve, 300));
    return MOCK_ALL_DOMAINS;
  },

  getDomainById: async (id: string, config?: SystemConfig): Promise<DomainListing | undefined> => {
     if (config?.dataProvider === 'd1') {
        // Implementation for specific fetch
     }
     await new Promise(resolve => setTimeout(resolve, 200));
     return MOCK_ALL_DOMAINS.find(d => d.id === id);
  },

  getMarketStats: async (config?: SystemConfig): Promise<MarketStats> => {
    return MOCK_STATS;
  },

  getTickerEvents: async (config?: SystemConfig): Promise<TickerItem[]> => {
    return MOCK_TICKER;
  },

  /**
   * Search and filter domains
   */
  searchDomains: async (query: string, categoryId?: string, config?: SystemConfig): Promise<DomainListing[]> => {
    if (config?.dataProvider === 'd1') {
       try {
          const res = await fetch(`${getApiUrl(config, `/domains?query=${encodeURIComponent(query)}`)}`);
          return await res.json();
       } catch (e) { console.error(e); }
    }

    await new Promise(resolve => setTimeout(resolve, 400));
    
    let results = MOCK_ALL_DOMAINS;
    if (query) {
      const lowerQuery = query.toLowerCase();
      results = results.filter(d => 
        (d.name && d.name.toLowerCase().includes(lowerQuery)) || 
        d.fullAddress.toLowerCase().includes(lowerQuery)
      );
    }
    if (categoryId && categoryId !== 'all') {
      results = results.filter(d => d.category === categoryId);
    }
    return results;
  },

  checkAvailability: async (name: string, config?: SystemConfig): Promise<DomainListing> => {
    await new Promise(resolve => setTimeout(resolve, 600));
    const cleanName = name.toLowerCase().replace('.niux.com', '').trim();
    
    // In a real D1 scenario, you'd hit /api/check?name=...
    
    const existing = MOCK_ALL_DOMAINS.find(d => d.name && d.name.toLowerCase() === cleanName);
    if (existing) {
      if (!existing.registeredDate) {
         return { ...existing, registeredDate: '2023-01-15', expiryDate: '2025-01-15' };
      }
      return existing;
    }
    return {
      id: `new_${Date.now()}`,
      name: cleanName,
      tld: '.niux.com',
      fullAddress: `${cleanName}.niux.com`,
      description: 'Available for immediate registration',
      price: 199,
      salePrice: 199,
      listingType: 'buy_now',
      currency: 'USD',
      category: 'other',
      gradientClass: 'from-blue-500 to-cyan-500',
      letter: cleanName.charAt(0).toUpperCase(),
      isPremium: false,
      status: 'available',
      isMarketplaceListed: true,
      allowRegistration: false,
      registrationQuota: 0
    };
  },

  getDomainConfig: async (domainId: string, config?: SystemConfig): Promise<DomainConfig> => {
    await new Promise(resolve => setTimeout(resolve, 500));
    return {
      domainId,
      recordType: 'REDIRECT',
      value: 'https://twitter.com/niux_official',
      ttl: 300,
      isActive: true,
      lastUpdated: new Date().toISOString()
    };
  },

  updateDomainConfig: async (configData: DomainConfig, sysConfig?: SystemConfig): Promise<boolean> => {
    console.log("Saving...", configData);
    await new Promise(resolve => setTimeout(resolve, 800));
    return true;
  },

  /**
   * ADMIN: Verify if the domain is properly pointed to our server via Cloudflare
   * [Real Implementation] Uses backend API to query DNS over HTTPS
   */
  verifyDomainDns: async (domain: string, config?: SystemConfig): Promise<DnsVerificationStatus> => {
     try {
       // Use backend proxy to avoid CORS issues and encapsulate logic
       // Even if config.dataProvider is local, we try to hit the relative API path
       // assuming Functions are available in the dev environment.
       const apiUrl = getApiUrl(config, `/domains/verify?domain=${encodeURIComponent(domain)}`);
       
       const res = await fetch(apiUrl);
       if (res.ok) {
         const data = await res.json();
         return data.status as DnsVerificationStatus;
       }
     } catch (e) {
       console.error("DNS Verify API failed:", e);
     }
     
     // Fallback for purely static export or network failure
     console.warn("DNS Verification failed to reach backend. Returning 'pending'.");
     return 'pending';
  }
};
