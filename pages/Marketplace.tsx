import React, { useEffect, useState } from 'react';
import { ProductCard } from '../components/UI/ProductCard';
import { DomainService } from '../services/domainService';
import { DomainListing } from '../types';
import { CATEGORIES } from '../constants';
import { useLanguage } from '../contexts/LanguageContext';
import { useConfig } from '../contexts/ConfigContext';

interface MarketplaceProps {
  initialQuery?: string;
}

export const Marketplace: React.FC<MarketplaceProps> = ({ initialQuery = '' }) => {
  const { t } = useLanguage();
  const { config } = useConfig();
  const [domains, setDomains] = useState<DomainListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');

  useEffect(() => {
    // Update local state if prop changes (e.g. searching from Header/Hero)
    setSearchQuery(initialQuery);
  }, [initialQuery]);

  useEffect(() => {
    const fetchDomains = async () => {
      setLoading(true);
      // Pass config to support D1 search
      const results = await DomainService.searchDomains(searchQuery, selectedCategory, config);
      setDomains(results);
      setLoading(false);
    };

    // Debounce slightly for better UX
    const timer = setTimeout(fetchDomains, 300);
    return () => clearTimeout(timer);
  }, [searchQuery, selectedCategory, config]);

  return (
    <div className="flex flex-1 flex-col md:flex-row min-h-[calc(100vh-64px)] animate-in fade-in duration-300">
      {/* Sidebar Filters */}
      <aside className="w-full md:w-64 border-r border-border bg-surface p-6 shrink-0">
        <h3 className="text-text-main font-bold mb-6 flex items-center gap-2">
          <span className="material-symbols-outlined text-primary">filter_list</span> {t.common.filters}
        </h3>
        
        <div className="mb-8">
          <label className="text-xs font-bold text-text-muted uppercase tracking-wider mb-3 block">{t.common.categories}</label>
          <div className="flex flex-col gap-2">
            {CATEGORIES.map(cat => (
              <button
                key={cat.id}
                onClick={() => setSelectedCategory(cat.id)}
                className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors w-full text-left ${
                  selectedCategory === cat.id
                    ? 'bg-primary/10 text-primary'
                    : 'text-text-muted hover:bg-background'
                }`}
              >
                <span className={`material-symbols-outlined text-[18px] ${selectedCategory === cat.id ? 'text-primary' : 'text-text-muted'}`}>
                  {cat.icon}
                </span>
                {cat.labelKey}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="text-xs font-bold text-text-muted uppercase tracking-wider mb-3 block">{t.common.priceRange}</label>
          <div className="flex gap-2 items-center text-sm text-text-muted">
             <span className="p-2 border border-border rounded bg-background w-full text-center">$0</span>
             <span>-</span>
             <span className="p-2 border border-border rounded bg-background w-full text-center">$10k+</span>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 p-4 md:p-8 overflow-y-auto">
        {/* Search Bar within Marketplace */}
        <div className="mb-8 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div>
             <h1 className="text-2xl font-bold text-text-main">Domain Marketplace</h1>
             <p className="text-text-muted text-sm mt-1">Found {domains.length} premium identities</p>
          </div>
          
          <div className="relative w-full md:w-80">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted">
              <span className="material-symbols-outlined text-[20px]">search</span>
            </span>
            <input 
              type="text" 
              placeholder={t.common.searchPlaceholder}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-surface border border-border rounded-lg pl-10 pr-4 py-2.5 text-sm text-text-main focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
            />
          </div>
        </div>

        {/* Results Grid */}
        {loading ? (
          <div className="flex justify-center items-center h-64">
             <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
          </div>
        ) : domains.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
            {domains.map(domain => (
              <ProductCard key={domain.id} product={domain} />
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <div className="size-16 bg-background rounded-full flex items-center justify-center mb-4">
               <span className="material-symbols-outlined text-text-muted text-3xl">search_off</span>
            </div>
            <h3 className="text-lg font-bold text-text-main">{t.common.noResults}</h3>
            <p className="text-text-muted max-w-md mt-2">
              Try adjusting your search terms or changing the category filter.
            </p>
            <button 
              onClick={() => {setSearchQuery(''); setSelectedCategory('all');}}
              className="mt-6 text-primary font-medium hover:underline"
            >
              {t.common.clearFilters}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};