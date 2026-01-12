
import React, { useEffect, useState } from 'react';
import { DomainListing, ViewType } from '../types';
import { DomainService } from '../services/domainService';
import { useLanguage } from '../contexts/LanguageContext';
import { useConfig } from '../contexts/ConfigContext';
import { useAuth } from '../contexts/AuthContext';
import { useUI } from '../contexts/UIContext';
import { Button } from '../components/UI/Button';
import { Card } from '../components/UI/Card';
import { ProductCard } from '../components/UI/ProductCard';
import { Breadcrumbs } from '../components/UI/Breadcrumbs';

interface DomainDetailsProps {
  queryName: string;
  onNavigate: (view: ViewType, id?: string) => void;
}

export const DomainDetails: React.FC<DomainDetailsProps> = ({ queryName, onNavigate }) => {
  const { t } = useLanguage();
  const { config } = useConfig();
  const { user, signIn } = useAuth();
  const { showToast } = useUI();
  
  const [domain, setDomain] = useState<DomainListing | null>(null);
  const [similarDomains, setSimilarDomains] = useState<DomainListing[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const check = async () => {
      if (!queryName) return;
      setLoading(true);
      const result = await DomainService.checkAvailability(queryName, config);
      setDomain(result);
      
      // Fetch similar domains (Mock logic: just get premium domains)
      const recommendations = await DomainService.getPremiumListings(config);
      setSimilarDomains(recommendations.filter(d => d.id !== result.id).slice(0, 4));
      
      setLoading(false);
    };
    check();
  }, [queryName, config]);

  const handleRegisterClick = () => {
    if (!user) {
        showToast("Please login to proceed.", "info");
        signIn();
        return;
    }
    // Navigate to registration page, passing the domain name as the identifier
    if (domain) {
        onNavigate('domain-registration', domain.fullAddress);
    }
  };

  if (!queryName) {
      return <div className="p-20 text-center text-text-muted">Please enter a domain name to search.</div>;
  }

  return (
    <div className="flex flex-col min-h-screen bg-background">
      {/* 1. Hero / Main Result Section */}
      <div className="relative pt-12 pb-20 px-4 md:px-10 border-b border-border overflow-hidden">
         {/* Background Decoration */}
         <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full max-w-7xl h-full opacity-30 pointer-events-none">
            <div className={`absolute top-10 right-10 w-64 h-64 rounded-full blur-[100px] ${domain?.status === 'available' ? 'bg-green-500/20' : 'bg-red-500/20'}`}></div>
            <div className="absolute bottom-10 left-10 w-64 h-64 bg-primary/10 rounded-full blur-[100px]"></div>
         </div>

         <div className="max-w-6xl mx-auto relative z-10">
            {/* Nav & Breadcrumbs */}
            <div className="mb-8">
                <Breadcrumbs 
                    items={[
                        { label: t.common.backToHome, onClick: () => onNavigate('home') },
                        { label: t.common.marketplace, onClick: () => onNavigate('marketplace') },
                        { label: queryName, isActive: true }
                    ]}
                />
            </div>

            {loading ? (
                <div className="animate-pulse flex flex-col items-center justify-center py-10">
                    <div className="h-16 w-96 bg-gray-200 dark:bg-gray-800 rounded-lg mb-6"></div>
                    <div className="h-8 w-48 bg-gray-200 dark:bg-gray-800 rounded-lg"></div>
                </div>
            ) : domain ? (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
                    
                    {/* Left: Domain Visuals */}
                    <div className="order-2 lg:order-1 animate-in slide-in-from-left-4 duration-500">
                        <div className={`
                            relative overflow-hidden rounded-3xl border p-8 md:p-12 text-center shadow-2xl transition-all
                            ${domain.status === 'available' 
                                ? 'bg-surface/50 border-green-500/30 shadow-green-500/10' 
                                : 'bg-surface/50 border-red-500/30 shadow-red-500/10 grayscale'}
                        `}>
                            {/* Status Pill */}
                            <div className="absolute top-6 left-1/2 -translate-x-1/2">
                                <span className={`
                                    inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider
                                    ${domain.status === 'available' 
                                        ? 'bg-green-500/10 text-green-500 border border-green-500/20' 
                                        : 'bg-red-500/10 text-red-500 border border-red-500/20'}
                                `}>
                                    <span className="relative flex h-2 w-2">
                                      <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${domain.status === 'available' ? 'bg-green-400' : 'bg-red-400'}`}></span>
                                      <span className={`relative inline-flex rounded-full h-2 w-2 ${domain.status === 'available' ? 'bg-green-500' : 'bg-red-500'}`}></span>
                                    </span>
                                    {domain.status === 'available' ? t.domainDetails.available : t.domainDetails.taken}
                                </span>
                            </div>

                            {/* Domain Name */}
                            <h1 className="text-4xl md:text-6xl font-black text-text-main mt-8 mb-4 tracking-tight break-all font-mono">
                                <span className="text-primary">{domain.name}</span>
                                <span className="text-text-muted">{domain.tld}</span>
                            </h1>

                            {/* Price / Action */}
                            {domain.status === 'available' ? (
                                <div className="mt-8 flex flex-col items-center gap-6">
                                    <div className="flex items-baseline gap-2">
                                        <span className="text-3xl font-bold text-text-main">
                                            {domain.salePrice > 0 ? `$${domain.salePrice}` : 'FREE'}
                                        </span>
                                        <span className="text-text-muted text-sm">/ year</span>
                                    </div>
                                    <Button 
                                        size="lg" 
                                        variant="success" 
                                        icon="shopping_cart" 
                                        onClick={handleRegisterClick}
                                        className="h-14 px-10 text-lg shadow-xl shadow-green-500/20 hover:scale-105 transition-transform"
                                    >
                                        {domain.salePrice > 0 ? t.common.buyNow : t.domainDetails.registerNow}
                                    </Button>
                                </div>
                            ) : (
                                <div className="mt-8">
                                    <p className="text-text-muted mb-4">{t.domainDetails.unavailable}</p>
                                    <Button variant="outline" onClick={() => onNavigate('marketplace')}>
                                        {t.domainDetails.searchAgain}
                                    </Button>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Right: Info / Features */}
                    <div className="order-1 lg:order-2 animate-in slide-in-from-right-4 duration-500">
                        {domain.status === 'available' ? (
                            <div className="space-y-8">
                                <div>
                                    <h2 className="text-3xl font-bold text-text-main mb-4">
                                        Why claim <span className="text-primary">{domain.fullAddress}</span>?
                                    </h2>
                                    <p className="text-text-muted text-lg leading-relaxed">
                                        This premium subdomain gives you an instant Web3 identity. 
                                        Compatible with IPFS, Wallets, and decentralized social graphs.
                                    </p>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    {[
                                        { icon: 'fingerprint', title: 'Digital Identity', desc: 'Your unique handle across the ecosystem.' },
                                        { icon: 'dns', title: 'Full DNS Control', desc: 'A, CNAME, TXT support.' },
                                        { icon: 'security', title: 'Secure & Private', desc: 'Data privacy by default.' },
                                        { icon: 'bolt', title: 'Instant Activation', desc: 'Live in seconds globally.' },
                                    ].map(feature => (
                                        <div key={feature.title} className="flex gap-4 p-4 rounded-xl border border-border bg-surface hover:border-primary/30 transition-colors">
                                            <div className="size-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                                                <span className="material-symbols-outlined">{feature.icon}</span>
                                            </div>
                                            <div>
                                                <h4 className="font-bold text-text-main">{feature.title}</h4>
                                                <p className="text-xs text-text-muted mt-1">{feature.desc}</p>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ) : (
                            <div className="space-y-6">
                                <Card>
                                    <div className="flex items-center gap-2 mb-6 border-b border-border pb-4">
                                        <span className="material-symbols-outlined text-text-muted">info</span>
                                        <h3 className="text-lg font-bold text-text-main">{t.domainDetails.whoisTitle}</h3>
                                    </div>
                                    <div className="space-y-4">
                                        <div className="flex justify-between">
                                            <span className="text-text-muted">{t.domainDetails.owner}</span>
                                            <span className="font-mono text-text-main">{domain.ownerId || 'Private'}</span>
                                        </div>
                                        <div className="flex justify-between">
                                            <span className="text-text-muted">{t.domainDetails.registrationDate}</span>
                                            <span className="text-text-main">{domain.registeredDate || '2023-01-01'}</span>
                                        </div>
                                        <div className="flex justify-between">
                                            <span className="text-text-muted">{t.domainDetails.expiryDate}</span>
                                            <span className="text-text-main">{domain.expiryDate || '2024-01-01'}</span>
                                        </div>
                                    </div>
                                </Card>
                                <div className="bg-blue-50 dark:bg-blue-900/10 p-6 rounded-xl border border-blue-100 dark:border-blue-900">
                                    <h4 className="font-bold text-blue-800 dark:text-blue-300 mb-2">Want this domain?</h4>
                                    <p className="text-sm text-blue-700 dark:text-blue-400 mb-4">
                                        The owner might be willing to sell. You can try making an offer via our brokerage service.
                                    </p>
                                    <Button size="sm" variant="secondary" fullWidth>{t.domainDetails.inquire}</Button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            ) : null}
         </div>
      </div>

      {/* 2. Similar / Recommended Domains */}
      <div className="flex-1 bg-surface px-4 md:px-10 py-16">
         <div className="max-w-6xl mx-auto">
            <h3 className="text-xl font-bold text-text-main mb-8 flex items-center gap-2">
                <span className="material-symbols-outlined text-primary">recommend</span>
                {t.home.premiumPicks}
            </h3>
            
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                {similarDomains.map(d => (
                    <ProductCard key={d.id} product={d} onNavigate={onNavigate} />
                ))}
            </div>
         </div>
      </div>
    </div>
  );
};
