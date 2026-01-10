
import React from 'react';
import { useConfig } from '../contexts/ConfigContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useAuth } from '../contexts/AuthContext';
import { Button } from '../components/UI/Button';
import { Card } from '../components/UI/Card';

export const Pricing: React.FC = () => {
  const { t } = useLanguage();
  const { config } = useConfig();
  const { user, upgradeToPro, signIn } = useAuth();

  const renderFeature = (text: string, included: boolean) => (
    <div className={`flex items-center gap-3 text-sm ${included ? 'text-text-main' : 'text-text-muted opacity-60'}`}>
      <span className={`material-symbols-outlined text-[20px] ${included ? 'text-green-500' : 'text-text-muted'}`}>
        {included ? 'check' : 'close'}
      </span>
      <span>{text}</span>
    </div>
  );

  return (
    <div className="px-4 md:px-10 lg:px-40 py-16 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="text-center max-w-2xl mx-auto mb-16">
        <h1 className="text-4xl font-black text-text-main mb-4">{t.pricing.title}</h1>
        <p className="text-text-muted text-lg">{t.pricing.subtitle}</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-8 max-w-4xl mx-auto">
        
        {/* Free Plan */}
        <div className="relative flex flex-col p-8 rounded-2xl border border-border bg-surface hover:shadow-xl transition-shadow duration-300">
          <div className="mb-6">
            <h3 className="text-xl font-bold text-text-main">{t.pricing.free.name}</h3>
            <p className="text-text-muted text-sm mt-1">{t.pricing.free.desc}</p>
          </div>
          <div className="flex items-baseline gap-1 mb-8">
            <span className="text-4xl font-black text-text-main">$0</span>
            <span className="text-text-muted text-sm">{t.pricing.forever}</span>
          </div>

          <div className="flex-1 space-y-4 mb-8">
            {renderFeature(
                `${t.pricing.features.domains}: ${config.plans.free.maxDomainsPerUser > 0 ? config.plans.free.maxDomainsPerUser : '1'}`, 
                true
            )}
            {renderFeature(t.pricing.features.redirect, config.plans.free.allowedRecordTypes.includes('REDIRECT'))}
            {renderFeature(t.pricing.features.dns, config.plans.free.allowedRecordTypes.includes('A'))}
            {renderFeature(t.pricing.features.supportBasic, true)}
          </div>

          <Button 
            variant="outline" 
            fullWidth
            onClick={() => !user ? signIn() : null}
            disabled={!!user} // If logged in, you are at least on Free
          >
            {user ? t.pricing.free.action : t.pricing.free.loginAction}
          </Button>
        </div>

        {/* Pro Plan */}
        <div className="relative flex flex-col p-8 rounded-2xl border-2 border-primary bg-surface shadow-2xl shadow-primary/10 scale-105 z-10">
          <div className="absolute top-0 right-0 bg-primary text-white text-xs font-bold px-3 py-1 rounded-bl-xl rounded-tr-lg">
            {t.pricing.pro.badge}
          </div>
          <div className="mb-6">
            <h3 className="text-xl font-bold text-text-main text-primary">{t.pricing.pro.name}</h3>
            <p className="text-text-muted text-sm mt-1">{t.pricing.pro.desc}</p>
          </div>
          <div className="flex items-baseline gap-1 mb-8">
            <span className="text-4xl font-black text-text-main">$5</span>
            <span className="text-text-muted text-sm">{t.pricing.monthly}</span>
          </div>

          <div className="flex-1 space-y-4 mb-8">
            {renderFeature(t.pricing.features.domainsUnlimited, true)}
            {renderFeature(t.pricing.features.redirect, true)}
            {renderFeature(t.pricing.features.dns, true)}
            {renderFeature(t.pricing.features.supportPriority, true)}
          </div>

          <Button 
            variant="primary" 
            fullWidth
            onClick={() => !user ? signIn('admin') : (user.plan === 'free' ? upgradeToPro() : null)}
            disabled={user?.plan === 'pro'}
          >
            {!user ? t.pricing.free.loginAction : (user.plan === 'pro' ? t.pricing.pro.currentAction : t.pricing.pro.action)}
          </Button>
        </div>

      </div>
    </div>
  );
};
