
import React from 'react';
import { useConfig } from '../../contexts/ConfigContext';

export const Footer: React.FC = () => {
  const { config } = useConfig();

  return (
    <footer className="border-t border-border bg-surface mt-auto">
      <div className="max-w-[1200px] mx-auto px-4 md:px-10 lg:px-40 py-10">
        <div className="flex flex-col md:flex-row justify-between items-center gap-6">
          <div className="flex items-center gap-2">
            {!config.branding.logoUrl && (
              <div className="size-6 flex items-center justify-center bg-gray-200 dark:bg-gray-700 rounded text-text-main">
                <span className="material-symbols-outlined text-sm">dns</span>
              </div>
            )}
            <span className="text-text-main font-bold text-sm">{config.branding.siteName}</span>
            <span className="text-text-muted text-sm ml-2">{config.branding.copyright}</span>
          </div>
          
          <div className="flex gap-6 flex-wrap justify-center">
            {['Terms', 'Privacy', 'Docs'].map(link => (
              <a key={link} href="#" className="text-text-muted hover:text-primary text-sm transition-colors">
                {link}
              </a>
            ))}
          </div>
          
          <div className="flex gap-4">
            <a href="#" className="text-text-muted hover:text-text-main transition-colors"><span className="material-symbols-outlined text-xl">thumb_up</span></a>
            <a href="#" className="text-text-muted hover:text-text-main transition-colors"><span className="material-symbols-outlined text-xl">share</span></a>
          </div>
        </div>
      </div>
    </footer>
  );
};
