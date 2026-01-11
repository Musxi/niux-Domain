
import React, { useState } from 'react';
import { useLanguage } from '../../contexts/LanguageContext';
import { useConfig } from '../../contexts/ConfigContext';
import { Button } from '../UI/Button';

interface HeroProps {
  onSearch: (query: string) => void;
}

export const Hero: React.FC<HeroProps> = ({ onSearch }) => {
  const { t } = useLanguage();
  const { config } = useConfig();
  const [searchTerm, setSearchTerm] = useState('');
  const [tld, setTld] = useState('.niux.com');

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchTerm.trim()) {
      onSearch(searchTerm);
    }
  };

  return (
    <div className="relative w-full overflow-hidden border-b border-border/50">
      {/* Abstract Background Glows */}
      <div className="absolute top-[-20%] left-1/2 -translate-x-1/2 w-[120%] h-[600px] bg-primary/10 blur-[120px] rounded-full pointer-events-none z-0"></div>
      <div className="absolute top-[20%] left-[10%] w-[300px] h-[300px] bg-purple-500/10 blur-[100px] rounded-full pointer-events-none z-0 animate-pulse-slow"></div>

      <div className="relative z-10 px-4 md:px-10 lg:px-40 flex flex-col items-center justify-center pt-24 pb-20">
        <div className="flex flex-col gap-8 text-center max-w-[900px]">
          
          {/* Badge */}
          <div className="flex items-center justify-center animate-fade-in">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-surface/50 backdrop-blur border border-border px-4 py-1.5 text-xs font-bold text-text-main shadow-sm hover:border-primary/50 transition-colors cursor-default">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-green-500"></span>
              </span>
              {t.hero.v2Badge}
            </span>
          </div>

          {/* Headlines */}
          <div className="space-y-4 animate-slide-up">
              <h1 className="text-text-main text-5xl md:text-7xl font-black leading-none tracking-tight">
                {config.branding.slogan.split(' ').map((word, i) => (
                    <span key={i} className={i === 1 ? 'text-transparent bg-clip-text bg-gradient-to-r from-primary to-purple-500' : ''}>
                        {word}{' '}
                    </span>
                ))}
              </h1>
              
              <h2 className="text-text-muted text-lg md:text-xl font-medium leading-relaxed max-w-2xl mx-auto">
                {config.branding.subSlogan}
              </h2>
          </div>

          {/* Search Module */}
          {config.modules.domainSearch && (
            <form onSubmit={handleSearch} className="mt-8 w-full max-w-[640px] mx-auto group animate-slide-up relative">
              {/* Glow effect on focus */}
              <div className="absolute -inset-1 bg-gradient-to-r from-primary to-purple-600 rounded-2xl blur opacity-20 group-focus-within:opacity-50 transition duration-500"></div>
              
              <div className="relative flex flex-col sm:flex-row w-full bg-surface rounded-xl shadow-2xl shadow-black/5 border border-border p-2 gap-2">
                
                <div className="flex items-center flex-1 pl-4 h-12 sm:h-auto">
                    <span className="material-symbols-outlined text-text-muted group-focus-within:text-primary transition-colors">search</span>
                    <input 
                        className="w-full bg-transparent border-none focus:ring-0 text-text-main placeholder:text-text-muted text-lg font-medium h-full ml-2"
                        placeholder={t.common.searchPlaceholder}
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                    />
                </div>
                
                <div className="flex items-center gap-2 pr-1">
                    <div className="hidden sm:block h-8 w-px bg-border mx-1"></div>
                    <select 
                        value={tld}
                        onChange={(e) => setTld(e.target.value)}
                        className="bg-transparent border-none text-text-main font-bold text-sm focus:ring-0 cursor-pointer hover:text-primary transition-colors py-2"
                    >
                        <option value=".niux.com">.niux.com</option>
                        <option value=".com">.com</option>
                        <option value=".eth">.eth</option>
                    </select>
                    
                    <Button type="submit" size="lg" className="h-12 px-8 rounded-lg shadow-lg shadow-primary/25">
                      {t.common.search}
                    </Button>
                </div>
              </div>
              
              {/* Popular Tags */}
              <div className="flex flex-wrap gap-2 mt-4 justify-center items-center text-sm font-medium text-text-muted">
                <span>{t.hero.popular}</span>
                {['web3', 'crypto', 'nft', 'dao', 'ai'].map(tag => (
                  <button 
                    type="button"
                    key={tag} 
                    onClick={() => onSearch(tag)}
                    className="px-2 py-0.5 rounded-md hover:bg-surface hover:text-primary transition-all cursor-pointer border border-transparent hover:border-border"
                  >
                    #{tag}
                  </button>
                ))}
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
