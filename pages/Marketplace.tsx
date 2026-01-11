
import React, { useEffect, useState } from 'react';
import { ProductCard, ProductCardSkeleton } from '../components/UI/ProductCard';
import { DomainService } from '../services/domainService';
import { DomainListing, ViewType } from '../types';
import { CATEGORIES } from '../constants';
import { useLanguage } from '../contexts/LanguageContext';
import { useConfig } from '../contexts/ConfigContext';

interface MarketplaceProps {
  initialQuery?: string;
  onNavigate: (view: ViewType, domainId?: string) => void;
}

export const Marketplace: React.FC<MarketplaceProps> = ({ initialQuery = '', onNavigate }) => {
  const { t } = useLanguage();
  const { config } = useConfig();
  const [domains, setDomains] = useState<DomainListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [isMobileFilterOpen, setIsMobileFilterOpen] = useState(false);

  useEffect(() => {
    setSearchQuery(initialQuery);
  }, [initialQuery]);

  useEffect(() => {
    const fetchDomains = async () => {
      setLoading(true);
      const results = await DomainService.searchDomains(searchQuery, selectedCategory, config);
      setDomains(results);
      setLoading(false);
    };

    const timer = setTimeout(fetchDomains, 300);
    return () => clearTimeout(timer);
  }, [searchQuery, selectedCategory, config]);

  return (
    <div className="flex flex-col lg:flex-row min-h-[calc(100vh-64px)] animate-fade-in bg-background">
      
      {/* Mobile Filter Toggle */}
      <div className="lg:hidden p-4 bg-surface border-b border-border flex items-center justify-between sticky top-[64px] z-30">
        <span className="font-bold text-text-main">{t.common.filters}</span>
        <button 
            onClick={() => setIsMobileFilterOpen(!isMobileFilterOpen)}
            className="flex items-center gap-2 text-sm font-medium text-primary"
        >
            <span className="material-symbols-outlined">filter_list</span>
            {isMobileFilterOpen ? 'Hide' : 'Show'}
        </button>
      </div>

      {/* Sidebar Filters */}
      <aside className={`
        w-full lg:w-72 bg-surface/50 backdrop-blur-xl border-b lg:border-b-0 lg:border-r border-border 
        lg:sticky lg:top-[64px] lg:h-[calc(100vh-64px)] lg:overflow-y-auto custom-scrollbar shrink-0
        transition-all duration-300 ease-in-out
        ${isMobileFilterOpen ? 'block' : 'hidden lg:block'}
      `}>
        <div className="p-6 space-y-8">
            <div>
                <h3 className="text-sm font-black text-text-main uppercase tracking-widest mb-4 flex items-center gap-2 opacity-80">
                    <span className="material-symbols-outlined text-base">category</span>
                    {t.common.categories}
                </h3>
                <div className="flex flex-col gap-1">
                    {CATEGORIES.map(cat => (
                    <button
                        key={cat.id}
                        onClick={() => setSelectedCategory(cat.id)}
                        className={`
                            group flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-all w-full text-left
                            ${selectedCategory === cat.id
                                ? 'bg-primary text-white shadow-lg shadow-primary/20'
                                : 'text-text-muted hover:bg-background hover:text-text-main'
                            }
                        `}
                    >
                        <div className="flex items-center gap-3">
                            <span className={`material-symbols-outlined text-[18px] ${selectedCategory === cat.id ? 'text-white' : 'text-text-muted group-hover:text-primary transition-colors'}`}>
                                {cat.icon}
                            </span>
                            {cat.labelKey}
                        </div>
                        {selectedCategory === cat.id && (
                            <span className="material-symbols-outlined text-[14px]">chevron_right</span>
                        )}
                    </button>
                    ))}
                </div>
            </div>

            <div>
                <h3 className="text-sm font-black text-text-main uppercase tracking-widest mb-4 flex items-center gap-2 opacity-80">
                    <span className="material-symbols-outlined text-base">attach_money</span>
                    {t.common.priceRange}
                </h3>
                <div className="flex items-center gap-2 text-sm">
                    <div className="bg-background border border-border rounded-lg p-2.5 flex-1 text-center font-mono text-text-muted">$0</div>
                    <span className="text-text-muted">-</span>
                    <div className="bg-background border border-border rounded-lg p-2.5 flex-1 text-center font-mono text-text-muted">$10k+</div>
                </div>
                <input type="range" className="w-full mt-4 accent-primary h-1 bg-border rounded-lg appearance-none cursor-pointer" />
            </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 p-4 md:p-8 lg:p-10">
        
        {/* Header Section */}
        <div className="flex flex-col md:flex-row justify-between items-end md:items-center gap-4 mb-10">
          <div>
             <h1 className="text-3xl font-black text-text-main tracking-tight">{t.common.marketplace}</h1>
             <p className="text-text-muted text-sm mt-2 font-medium">
                {loading ? t.common.loading : `${domains.length} premium identities available`}
             </p>
          </div>
          
          <div className="relative w-full md:w-96 group">
            <div className="absolute inset-0 bg-primary/20 blur-xl rounded-full opacity-0 group-focus-within:opacity-100 transition-opacity duration-500 pointer-events-none"></div>
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted group-focus-within:text-primary transition-colors">
              <span className="material-symbols-outlined text-[20px]">search</span>
            </span>
            <input 
              type="text" 
              placeholder={t.common.searchPlaceholder}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="relative w-full bg-surface border border-border rounded-xl pl-10 pr-4 py-3 text-sm text-text-main placeholder:text-text-muted focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary shadow-sm transition-all"
            />
          </div>
        </div>

        {/* Results Grid */}
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-3 2xl:grid-cols-4 gap-6">
             {Array.from({ length: 8 }).map((_, i) => (
                <ProductCardSkeleton key={i} />
             ))}
          </div>
        ) : domains.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-3 2xl:grid-cols-4 gap-6 animate-slide-up">
            {domains.map(domain => (
              <ProductCard key={domain.id} product={domain} onNavigate={onNavigate} />
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-32 text-center rounded-3xl border border-dashed border-border bg-surface/30">
            <div className="size-20 bg-surface rounded-full flex items-center justify-center mb-6 shadow-sm">
               <span className="material-symbols-outlined text-text-muted text-4xl">search_off</span>
            </div>
            <h3 className="text-xl font-bold text-text-main">{t.common.noResults}</h3>
            <p className="text-text-muted max-w-md mt-2 mb-8">
              We couldn't find any domains matching your criteria. Try adjusting your filters or search term.
            </p>
            <button 
              onClick={() => {setSearchQuery(''); setSelectedCategory('all');}}
              className="px-6 py-2.5 rounded-lg bg-primary text-white font-bold hover:bg-blue-600 transition-colors shadow-lg shadow-blue-500/20"
            >
              {t.common.clearFilters}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
