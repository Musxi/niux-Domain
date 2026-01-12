
import React, { useEffect, useState } from 'react';
import { useLanguage } from '../../contexts/LanguageContext';
import { ShowcaseService } from '../../services/showcaseService';
import { ShowcaseItem } from '../../types';
import { Badge } from '../UI/Badge';

export const ShowcaseSection: React.FC = () => {
  const { t } = useLanguage();
  const [items, setItems] = useState<ShowcaseItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetch = async () => {
      setLoading(true);
      const data = await ShowcaseService.getApprovedItems();
      setItems(data);
      setLoading(false);
    };
    fetch();
  }, []);

  if (loading) return null; // Or skeleton
  if (items.length === 0) return null;

  return (
    <div className="px-4 md:px-10 lg:px-40 py-16 bg-background border-t border-border">
      <div className="max-w-[1200px] mx-auto">
        <div className="flex flex-col items-center text-center mb-12 animate-slide-up">
            <Badge label={t.showcase.builtWith} variant="info" icon="code" />
            <h2 className="text-3xl md:text-4xl font-black text-text-main mt-4 mb-2">
                {t.showcase.title}
            </h2>
            <p className="text-text-muted text-lg max-w-2xl">
                {t.showcase.subtitle}
            </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
            {items.map((item, idx) => (
                <a 
                    key={item.id} 
                    href={`https://${item.domain}`} 
                    target="_blank" 
                    rel="noopener noreferrer"
                    className="group block rounded-2xl overflow-hidden border border-border bg-surface hover:shadow-2xl hover:shadow-primary/10 transition-all duration-300 hover:-translate-y-1 animate-in fade-in slide-in-from-bottom-4"
                    style={{ animationDelay: `${idx * 100}ms` }}
                >
                    {/* Image Container */}
                    <div className="relative h-48 overflow-hidden bg-gray-100 dark:bg-gray-800">
                        <img 
                            src={item.imageUrl} 
                            alt={item.title} 
                            className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end p-4">
                            <span className="text-white font-bold flex items-center gap-1">
                                {t.showcase.visitSite} <span className="material-symbols-outlined text-sm">open_in_new</span>
                            </span>
                        </div>
                    </div>

                    {/* Content */}
                    <div className="p-6">
                        <div className="flex items-start justify-between mb-2">
                            <h3 className="font-bold text-lg text-text-main group-hover:text-primary transition-colors">
                                {item.title}
                            </h3>
                        </div>
                        <p className="text-sm text-text-muted mb-4 line-clamp-2">
                            {item.description}
                        </p>
                        
                        <div className="flex flex-wrap gap-2">
                            <span className="text-xs font-mono bg-primary/5 text-primary px-2 py-1 rounded border border-primary/10">
                                {item.domain}
                            </span>
                            {item.tags.map(tag => (
                                <span key={tag} className="text-xs bg-gray-100 dark:bg-gray-800 text-text-muted px-2 py-1 rounded">
                                    #{tag}
                                </span>
                            ))}
                        </div>
                    </div>
                </a>
            ))}
        </div>
      </div>
    </div>
  );
};
