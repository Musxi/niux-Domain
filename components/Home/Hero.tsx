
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
    <div className="relative w-full overflow-hidden">
      {/* Abstract Background Glow */}
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full h-[600px] bg-primary/10 blur-[120px] rounded-full pointer-events-none z-0"></div>

      <div className="relative z-10 px-4 md:px-10 lg:px-40 flex flex-col items-center justify-center pt-20 pb-16">
        <div className="flex flex-col gap-6 text-center max-w-[800px]">
          <div className="flex items-center justify-center gap-2 mb-2">
            <span className="inline-flex items-center rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary ring-1 ring-inset ring-primary/20">
              <span className="material-symbols-outlined text-[14px] mr-1">rocket_launch</span>
              {t.hero.v2Badge}
            </span>
          </div>

          <h1 className="text-text-main text-5xl md:text-6xl font-black leading-tight tracking-[-0.033em]">
             {/* Use configured slogan as the main title */}
             {config.branding.slogan}
          </h1>
          
          <h2 className="text-text-muted text-lg font-normal leading-relaxed max-w-2xl mx-auto">
             {config.branding.subSlogan}
          </h2>

          {config.modules.domainSearch && (
            <form onSubmit={handleSearch} className="mt-6 w-full max-w-[600px] mx-auto group animate-in fade-in zoom-in-95 duration-500">
              <div className="flex flex-col h-16 w-full shadow-lg shadow-primary/5 rounded-xl transition-shadow duration-300 group-focus-within:shadow-primary/20 group-focus-within:shadow-xl">
                <div className="flex w-full flex-1 items-stretch rounded-xl h-full overflow-hidden border border-border bg-surface group-focus-within:border-primary transition-colors">
                  <div className="text-text-muted flex items-center justify-center pl-5">
                    <span className="material-symbols-outlined text-[24px]">search</span>
                  </div>
                  
                  <input 
                    className="flex w-full min-w-0 flex-1 resize-none overflow-hidden bg-transparent text-text-main focus:outline-none border-none h-full placeholder:text-text-muted px-4 text-base font-medium"
                    placeholder={t.common.searchPlaceholder}
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                  />
                  
                  <div className="hidden sm:flex items-center h-full">
                    <div className="h-8 w-[1px] bg-border"></div>
                    <div className="relative h-full flex items-center">
                      <select 
                        value={tld}
                        onChange={(e) => setTld(e.target.value)}
                        className="appearance-none bg-transparent border-none text-text-main font-bold py-2 pl-4 pr-9 focus:ring-0 cursor-pointer h-full text-sm outline-none"
                      >
                        <option className="bg-surface" value=".niux.com">.niux.com</option>
                        <option className="bg-surface" value=".com">.com</option>
                        <option className="bg-surface" value=".eth">.eth</option>
                      </select>
                      <div className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 flex items-center text-text-muted">
                        <span className="material-symbols-outlined text-[20px]">expand_more</span>
                      </div>
                    </div>
                  </div>
                  
                  <div className="flex items-center justify-center pr-2 pl-2">
                    <Button type="submit" size="lg" className="h-12 shadow-md">
                      {t.common.search}
                    </Button>
                  </div>
                </div>
              </div>
              
              <div className="flex gap-3 mt-3 justify-center text-xs text-text-muted">
                <span>{t.hero.popular}</span>
                {['web3', 'crypto', 'nft', 'dao'].map(tag => (
                  <button 
                    type="button"
                    key={tag} 
                    onClick={() => onSearch(tag)}
                    className="hover:text-primary underline decoration-dotted bg-transparent border-none cursor-pointer p-0"
                  >
                    {tag}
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
