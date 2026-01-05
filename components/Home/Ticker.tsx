import React, { useEffect, useState } from 'react';
import { DomainService } from '../../services/domainService';
import { TickerItem } from '../../types';

export const Ticker: React.FC = () => {
  const [items, setItems] = useState<TickerItem[]>([]);

  useEffect(() => {
    DomainService.getTickerEvents().then(setItems);
  }, []);

  return (
    <div className="w-full border-y border-border bg-surface/50 backdrop-blur-sm">
      <div className="px-4 md:px-40 py-3 flex justify-center overflow-hidden">
        <div className="text-text-muted text-sm font-medium whitespace-nowrap flex items-center gap-6 overflow-x-auto no-scrollbar">
          {items.map((item, index) => (
            <React.Fragment key={item.id}>
              <span className="flex items-center gap-1 min-w-fit">
                <span className={`material-symbols-outlined text-sm ${item.colorClass}`}>{item.icon}</span> 
                {item.text} <span className="text-text-main font-bold">{item.highlight}</span> {item.meta}
              </span>
              {index < items.length - 1 && (
                <span className="text-border">|</span>
              )}
            </React.Fragment>
          ))}
        </div>
      </div>
    </div>
  );
};