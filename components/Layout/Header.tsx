
import React from 'react';
import { useLanguage } from '../../contexts/LanguageContext';
import { useAuth } from '../../contexts/AuthContext';
import { useConfig } from '../../contexts/ConfigContext';
import { ViewType } from '../../types';
import { Button } from '../UI/Button';
import { Badge } from '../UI/Badge';

interface HeaderProps {
  currentView: ViewType;
  onNavigate: (view: ViewType) => void;
}

export const Header: React.FC<HeaderProps> = ({ currentView, onNavigate }) => {
  const { t, language, setLanguage } = useLanguage();
  const { user, signIn, signOut, role, isLoading, switchIdentity } = useAuth();
  const { config } = useConfig();

  const navItems = [
    ...(config.modules.marketplace ? [{ label: t.common.buyNow, view: 'marketplace' as ViewType }] : []),
    { label: t.common.price, view: 'pricing' as ViewType },
  ];

  const handleAuthAction = () => {
    if (user) {
      signOut();
      onNavigate('home');
    } else {
      signIn(); 
    }
  };

  const toggleLang = () => {
    setLanguage(language === 'zh' ? 'en' : 'zh');
  };

  return (
    <header className="sticky top-0 z-50 flex items-center justify-between whitespace-nowrap border-b border-border bg-surface/80 backdrop-blur-md px-4 md:px-10 py-3 transition-colors duration-200">
      <div 
        className="flex items-center gap-4 text-text-main cursor-pointer group"
        onClick={() => onNavigate('home')}
      >
        {config.branding.logoUrl ? (
          <img src={config.branding.logoUrl} alt="Logo" className="h-8 w-auto object-contain" />
        ) : (
          <div className="size-8 flex items-center justify-center bg-primary rounded-lg text-white group-hover:scale-105 transition-transform">
            <span className="material-symbols-outlined text-xl">dns</span>
          </div>
        )}
        <h2 className="text-lg font-bold leading-tight tracking-[-0.015em]">
          {config.branding.siteName}
        </h2>
      </div>
      
      <div className="flex flex-1 justify-end gap-4 md:gap-8 items-center">
        <nav className="hidden md:flex items-center gap-6">
          {navItems.map((item) => (
            <button 
              key={item.label} 
              onClick={() => onNavigate(item.view)}
              className={`text-sm font-medium leading-normal transition-colors ${
                currentView === item.view 
                  ? 'text-primary font-bold' 
                  : 'text-text-muted hover:text-primary'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        {role === 'admin' && (
           <Button variant="ghost" size="sm" onClick={() => onNavigate('admin-dashboard')} className="text-orange-600 hover:bg-orange-50 hover:text-orange-600">
             {t.common.adminPanel}
           </Button>
        )}
        {role === 'user' && (
           <Button variant="ghost" size="sm" onClick={() => onNavigate('user-dashboard')} className="text-blue-600 hover:bg-blue-50 hover:text-blue-600">
             {t.common.myDomains}
           </Button>
        )}
        
        <div className="flex items-center gap-3">
          <button 
            onClick={toggleLang}
            className="text-xs font-bold text-text-muted border border-border rounded px-2 py-1 hover:bg-background uppercase"
          >
            {language}
          </button>

          {user && (
             <button 
                onClick={switchIdentity}
                className="hidden sm:inline-flex hover:scale-105 active:scale-95 transition-transform cursor-pointer focus:outline-none"
                title="Click to switch Identity (Free -> Pro -> Admin)"
             >
                 <Badge 
                    label={user.role === 'admin' ? 'ADMIN' : (user.plan === 'pro' ? 'PRO' : 'FREE')} 
                    variant={user.role === 'admin' ? 'warning' : (user.plan === 'pro' ? 'info' : 'neutral')} 
                    icon="autorenew"
                 />
             </button>
          )}

          {user && user.avatar && (
            <img src={user.avatar} alt="Avatar" className="size-8 rounded-full border border-border" />
          )}

          <Button 
            onClick={handleAuthAction}
            variant={user ? "secondary" : "primary"}
            icon={user ? 'logout' : 'login'}
            isLoading={isLoading}
            className="min-w-[84px]"
          >
            {user ? t.common.logout : t.common.login}
          </Button>
        </div>
      </div>
    </header>
  );
};
