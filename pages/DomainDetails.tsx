
import React, { useEffect, useState } from 'react';
import { DomainListing } from '../types';
import { DomainService } from '../services/domainService';
import { useLanguage } from '../contexts/LanguageContext';
import { useConfig } from '../contexts/ConfigContext';
import { Button } from '../components/UI/Button';
import { Card } from '../components/UI/Card';
import { Badge } from '../components/UI/Badge';
import { Skeleton } from '../components/UI/Skeleton';

interface DomainDetailsProps {
  queryName: string;
  onNavigate: (view: any) => void;
}

export const DomainDetails: React.FC<DomainDetailsProps> = ({ queryName, onNavigate }) => {
  const { t } = useLanguage();
  const { config } = useConfig();
  const [domain, setDomain] = useState<DomainListing | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const check = async () => {
      setLoading(true);
      const result = await DomainService.checkAvailability(queryName, config);
      setDomain(result);
      setLoading(false);
    };
    check();
  }, [queryName, config]);

  const handleRegister = () => {
    alert("Integration with payment gateway coming soon!");
  };

  const handleContact = () => {
    alert("Contact form coming soon!");
  };

  return (
    <div className="px-4 md:px-10 lg:px-40 py-10 animate-in fade-in duration-500 min-h-[80vh]">
      
      {/* Search Header */}
      <div className="flex items-center gap-4 mb-8">
        <Button variant="ghost" icon="arrow_back" onClick={() => onNavigate('home')} className="pl-0">
          {t.common.search}
        </Button>
        <h1 className="text-2xl font-bold font-mono text-text-main">
          {queryName || '...'}
        </h1>
      </div>

      <div className="max-w-3xl mx-auto">
        
        {loading ? (
            <div className="rounded-2xl p-8 mb-8 text-center border bg-surface border-border">
                <Skeleton variant="circular" width={80} height={80} className="mx-auto mb-4" />
                <Skeleton variant="text" width="60%" height={32} className="mx-auto mb-2" />
                <div className="mt-8 flex flex-col items-center gap-4">
                    <Skeleton variant="text" width="120px" height={40} />
                    <Skeleton variant="rectangular" width={160} height={48} />
                </div>
            </div>
        ) : domain ? (
            <>
                {/* Main Status Card */}
                <div className={`rounded-2xl p-8 mb-8 text-center border ${domain.status === 'available' ? 'bg-green-50 dark:bg-green-900/10 border-green-200 dark:border-green-900' : 'bg-red-50 dark:bg-red-900/10 border-red-200 dark:border-red-900'}`}>
                    <div className={`size-20 mx-auto rounded-full flex items-center justify-center mb-4 ${domain.status === 'available' ? 'bg-green-100 text-green-600' : 'bg-red-100 text-red-600'}`}>
                        <span className="material-symbols-outlined text-4xl">
                            {domain.status === 'available' ? 'check_circle' : 'block'}
                        </span>
                    </div>
                    
                    <h2 className={`text-3xl font-bold mb-2 ${domain.status === 'available' ? 'text-green-700 dark:text-green-400' : 'text-red-700 dark:text-red-400'}`}>
                        {domain.status === 'available' ? t.domainDetails.available : t.domainDetails.unavailable}
                    </h2>
                    
                    {domain.status === 'available' ? (
                        <div className="mt-6">
                            <div className="text-4xl font-bold text-text-main mb-6">
                                {domain.listingType === 'negotiate' ? (
                                    <span className="text-primary">{t.common.negotiable}</span>
                                ) : (
                                    <>
                                        ${domain.price} <span className="text-base font-normal text-text-muted">/ yr</span>
                                    </>
                                )}
                            </div>
                            <div className="flex justify-center gap-4">
                                {domain.listingType === 'negotiate' ? (
                                    <Button size="lg" icon="mail" onClick={handleContact} variant="secondary">
                                    {t.domainDetails.inquire}
                                    </Button>
                                ) : (
                                    <Button size="lg" icon="shopping_cart" onClick={handleRegister}>
                                    {t.domainDetails.registerNow}
                                    </Button>
                                )}
                            </div>
                        </div>
                    ) : (
                        <p className="text-text-muted mt-2">{t.domainDetails.whoisDesc}</p>
                    )}
                </div>

                {/* WHOIS Info (Only if taken) */}
                {domain.status !== 'available' && (
                <Card className="animate-in slide-in-from-bottom-4 duration-700">
                    <div className="flex items-center gap-2 mb-6 border-b border-border pb-4">
                        <span className="material-symbols-outlined text-text-muted">fingerprint</span>
                        <h3 className="text-lg font-bold text-text-main">{t.domainDetails.whoisTitle}</h3>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-y-6 gap-x-12">
                        <div>
                            <label className="text-xs uppercase font-bold text-text-muted mb-1 block">{t.domainDetails.status}</label>
                            <Badge label={t.domainDetails.taken} variant="warning" />
                        </div>
                        <div>
                            <label className="text-xs uppercase font-bold text-text-muted mb-1 block">{t.domainDetails.owner}</label>
                            <div className="font-mono text-sm text-text-main truncate">
                                {domain.ownerId ? `User #${domain.ownerId}` : 'Private'}
                            </div>
                        </div>
                        <div>
                            <label className="text-xs uppercase font-bold text-text-muted mb-1 block">{t.domainDetails.registrar}</label>
                            <div className="text-sm text-text-main font-medium">Niux Inc.</div>
                        </div>
                        <div>
                            <label className="text-xs uppercase font-bold text-text-muted mb-1 block">{t.domainDetails.registrationDate}</label>
                            <div className="text-sm text-text-main font-medium">{domain.registeredDate || '2023-05-12'}</div>
                        </div>
                        <div>
                            <label className="text-xs uppercase font-bold text-text-muted mb-1 block">{t.domainDetails.expiryDate}</label>
                            <div className="text-sm text-text-main font-medium">{domain.expiryDate || '2025-05-12'}</div>
                        </div>
                    </div>
                    
                    <div className="mt-8 pt-6 border-t border-border flex justify-center">
                        <Button variant="outline" onClick={() => onNavigate('home')}>
                            {t.domainDetails.searchAgain}
                        </Button>
                    </div>
                </Card>
                )}
            </>
        ) : null}
      </div>
    </div>
  );
};
