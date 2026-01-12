
import React, { useEffect, useState } from 'react';
import { DomainService } from '../../services/domainService';
import { TickerItem } from '../../types';

export const Ticker: React.FC = () => {
  const [items, setItems] = useState<TickerItem[]>([]);

  useEffect(() => {
    DomainService.getTickerEvents().then(setItems);
  }, []);

  if (items.length === 0) return null;

  // Duplicate items to ensure seamless loop
  // We need enough items to overflow the screen width for the effect to work well.
  // 3 sets usually covers wide screens (4k) if the list is short.
  const displayItems = [...items, ...items, ...items];

  return (
    <div className="w-full border-y border-border bg-surface/50 backdrop-blur-sm relative z-20">
      
      {/* Gradient Masks for smooth fade in/out */}
      <div className="absolute left-0 top-0 bottom-0 w-16 md:w-32 bg-gradient-to-r from-background to-transparent z-10 pointer-events-none"></div>
      <div className="absolute right-0 top-0 bottom-0 w-16 md:w-32 bg-gradient-to-l from-background to-transparent z-10 pointer-events-none"></div>

      <div className="flex overflow-hidden py-3">
        {/* The track moves -50% (half its width) then resets, creating the loop */}
        <div className="animate-scroll flex items-center">
          {displayItems.map((item, index) => (
            <React.Fragment key={`${item.id}-${index}`}>
              <div className="flex items-center gap-2 mx-6 text-sm font-medium whitespace-nowrap group cursor-default transition-opacity hover:opacity-100 opacity-80">
                 <div className={`p-1 rounded-full bg-surface/80 border border-border ${item.colorClass}`}>
                    <span className="material-symbols-outlined text-[18px] block">{item.icon}</span> 
                 </div>
                 <span className="text-text-muted">
                    {item.text} <span className="text-text-main font-bold border-b border-dashed border-text-muted/50 group-hover:border-primary group-hover:text-primary transition-colors">{item.highlight}</span>
                 </span>
                 <span className="text-xs text-text-muted/60 ml-1 font-mono">{item.meta}</span>
              </div>
              
              {/* Vertical Separator */}
              <div className="h-4 w-px bg-border/60"></div>
            </React.Fragment>
          ))}
        </div>
      </div>
    </div>
  );
};
