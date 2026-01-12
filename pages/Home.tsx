
import React, { useEffect, useState } from 'react';
import { Hero } from '../components/Home/Hero';
import { Ticker } from '../components/Home/Ticker';
import { ShowcaseSection } from '../components/Home/ShowcaseSection';
import { CommunityFeed } from '../components/Home/CommunityFeed';
import { StatCard } from '../components/UI/StatCard';
import { ProductCard } from '../components/UI/ProductCard';
import { DomainService } from '../services/domainService';
import { DomainListing, MarketStats } from '../types';
import { CATEGORIES } from '../constants';
import { ViewType } from '../types';
import { useLanguage } from '../contexts/LanguageContext';
import { useConfig } from '../contexts/ConfigContext';

interface HomeProps {
  onSearch: (query: string) => void;
  onNavigate: (view: ViewType, domainId?: string) => void;
}

export const Home: React.FC<HomeProps> = ({ onSearch, onNavigate }) => {
  const { t } = useLanguage();
  const { config } = useConfig();
  const [stats, setStats] = useState<MarketStats | null>(null);
  const [premiumDomains, setPremiumDomains] = useState<DomainListing[]>([]);

  useEffect(() => {
    const fetchData = async () => {
      // Pass config to service to determine if we fetch Mock or D1
      const statsData = await DomainService.getMarketStats(config);
      const domainsData = await DomainService.getPremiumListings(config);
      setStats(statsData);
      setPremiumDomains(domainsData);
    };
    fetchData();
  }, [config.dataProvider, config.d1.apiBaseUrl]); // Re-fetch if provider changes

  return (
    <div className="flex flex-1 flex-col animate-in fade-in duration-500">
      <Hero onSearch={onSearch} />
      <Ticker />
      
      {/* Stats Section */}
      <div className="px-4 md:px-10 lg:px-40 py-10">
        <div className="max-w-[1200px] mx-auto">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {stats && (
              <>
                {config.modules.stats.totalRegistered && (
                  <StatCard 
                    label={t.stats.totalRegistered} 
                    value={stats.totalRegistered.toLocaleString()} 
                    change={`+${stats.registeredChange}% ${t.stats.thisWeek}`}
                    icon="public" 
                    trend="up"
                  />
                )}
                {config.modules.stats.totalUsers && (
                  <StatCard 
                    label={t.stats.totalUsers}
                    value={stats.totalUsers.toLocaleString()} 
                    change={`+${stats.usersChange}% ${t.stats.thisWeek}`}
                    icon="groups" 
                    trend="up"
                  />
                )}
                {config.modules.stats.registrationsToday && (
                  <StatCard 
                    label={t.stats.registrationsToday} 
                    value={`+${stats.registrationsToday}`} 
                    change="High Activity"
                    icon="trending_up" 
                    trend="up"
                  />
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Showcase Section (New) */}
      {config.modules.showcase && <ShowcaseSection />}

      {/* Community Feed Section (New) */}
      {config.modules.community && <CommunityFeed onNavigate={onNavigate} />}

      {/* Premium Listings & Categories (Controlled by Marketplace module switch) */}
      {config.modules.marketplace && (
        <div className="px-4 md:px-10 lg:px-40 py-20 bg-surface/50">
          <div className="max-w-[1200px] mx-auto">
            <div className="flex items-center justify-between mb-8">
              <h2 className="text-gray-900 dark:text-white text-2xl font-bold leading-tight flex items-center gap-2">
                <span className="material-symbols-outlined text-[#137fec]">verified</span> {t.home.premiumPicks}
              </h2>
              <button 
                onClick={() => onNavigate('marketplace')}
                className="text-[#137fec] text-sm font-bold hover:underline flex items-center cursor-pointer"
              >
                {t.common.viewAll} <span className="material-symbols-outlined text-sm ml-1">arrow_forward</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
              {premiumDomains.map(domain => (
                <ProductCard key={domain.id} product={domain} onNavigate={onNavigate} />
              ))}
            </div>

            {/* Categories */}
            <div className="mt-10">
              <h3 className="text-gray-900 dark:text-white text-lg font-bold mb-4">{t.home.trendingCategories}</h3>
              <div className="flex flex-wrap gap-4">
                {CATEGORIES.slice(1).map(cat => (
                  <button 
                    key={cat.id} 
                    onClick={() => onNavigate('marketplace')} 
                    className="flex items-center gap-2 px-4 py-3 bg-white dark:bg-[#1c2127] border border-gray-200 dark:border-[#283039] rounded-lg hover:border-[#137fec] transition-colors cursor-pointer"
                  >
                    <span className={`material-symbols-outlined ${cat.colorClass}`}>{cat.icon}</span>
                    <span className="text-gray-700 dark:text-gray-200 font-medium">{cat.labelKey}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
