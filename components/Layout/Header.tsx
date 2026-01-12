
import React, { useState } from 'react';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { useConfig } from '@/contexts/ConfigContext';
import { useTheme } from '@/contexts/ThemeContext';
import { ViewType } from '@/types';
import { THEME_PRESETS } from '@/constants';
import { Button } from '../UI/Button';
import { Badge } from '../UI/Badge';
import { Logo } from '../UI/Logo'; // Imported Logo
import { MockLoginModal } from '../Auth/MockLoginModal';

interface HeaderProps {
  currentView: ViewType;
  onNavigate: (view: ViewType) => void;
}

export const Header: React.FC<HeaderProps> = ({ currentView, onNavigate }) => {
  const { t, language, setLanguage } = useLanguage();
  const { user, signIn, signOut, role, isLoading, switchIdentity, canSwitchIdentity } = useAuth();
  const { config } = useConfig();
  const { theme, setTheme, resolvedTheme } = useTheme();
  const [showLoginModal, setShowLoginModal] = useState(false);

  const navItems = [
    ...(config.modules.marketplace ? [{ label: t.common.buyNow, view: 'marketplace' as ViewType }] : []),
    ...(config.modules.community ? [{ label: t.common.community, view: 'community' as ViewType }] : []),
    { label: t.common.pricingNav, view: 'pricing' as ViewType },
  ];

  const handleAuthAction = () => {
    if (user) {
      signOut();
      onNavigate('home');
    } else {
      if (config.authProvider === 'local') {
        setShowLoginModal(true);
      } else {
        signIn();
      }
    }
  };

  const toggleLang = () => {
    setLanguage(language === 'zh' ? 'en' : 'zh');
  };

  const cycleTheme = () => {
      const currentIndex = THEME_PRESETS.findIndex(p => p.id === theme);
      const nextIndex = (currentIndex + 1) % THEME_PRESETS.length;
      setTheme(THEME_PRESETS[nextIndex].id);
  };

  const getThemeIcon = () => {
      switch (theme) {
          case 'light': return 'light_mode';
          case 'dark': return 'dark_mode';
          case 'system': return 'contrast';
          case 'midnight': return 'bedtime';
          case 'forest': return 'forest';
          case 'ocean': return 'water_drop';
          default: return 'palette';
      }
  };

  return (
    <>
      <header className="sticky top-0 z-50 flex items-center justify-between whitespace-nowrap border-b border-border bg-surface/80 backdrop-blur-md px-4 md:px-10 py-3 transition-colors duration-200">
        <div 
          className="cursor-pointer hover:opacity-90 transition-opacity"
          onClick={() => onNavigate('home')}
        >
          <Logo />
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
             <Button variant="ghost" size="sm" onClick={() => onNavigate('admin-dashboard')} className="text-warning hover:bg-warning/10 hover:text-warning font-bold border border-warning/30">
               {t.common.adminPanel}
             </Button>
          )}
          {role === 'user' && (
             <Button variant="ghost" size="sm" onClick={() => onNavigate('user-dashboard')} className="text-info hover:bg-info/10 hover:text-info">
               {t.common.myDomains}
             </Button>
          )}
          
          <div className="flex items-center gap-3">
            {user && (
               <button 
                  onClick={canSwitchIdentity ? switchIdentity : undefined}
                  className={`hidden sm:inline-flex transition-transform focus:outline-none ${canSwitchIdentity ? 'hover:scale-105 active:scale-95 cursor-pointer' : 'cursor-default opacity-90'}`}
                  title={canSwitchIdentity ? "Dev Mode: Switch Role" : "Role Managed by Login"}
                  disabled={!canSwitchIdentity}
               >
                   <Badge 
                      label={user.role === 'admin' ? 'ADMIN' : (user.plan === 'pro' ? 'PRO' : 'FREE')} 
                      variant={user.role === 'admin' ? 'warning' : (user.plan === 'pro' ? 'info' : 'neutral')} 
                      icon={canSwitchIdentity ? "autorenew" : "lock"}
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

            <div className="flex items-center border border-border rounded-lg overflow-hidden h-8">
                <button 
                  onClick={toggleLang}
                  className="px-2 h-full text-xs font-bold text-text-muted hover:bg-background hover:text-text-main transition-colors uppercase border-r border-border"
                >
                  {language}
                </button>
                <button 
                  onClick={cycleTheme}
                  className="px-2 h-full text-text-muted hover:bg-background hover:text-text-main transition-colors flex items-center justify-center w-8"
                  title={`Current: ${theme} (Resolved: ${resolvedTheme})`}
                >
                  <span className="material-symbols-outlined text-[16px]">{getThemeIcon()}</span>
                </button>
            </div>
          </div>
        </div>
      </header>

      <MockLoginModal 
        isOpen={showLoginModal} 
        onClose={() => setShowLoginModal(false)} 
      />
    </>
  );
};
