
import React from 'react';

export interface BreadcrumbItem {
  label: string;
  onClick?: () => void;
  isActive?: boolean;
}

interface BreadcrumbsProps {
  items: BreadcrumbItem[];
  className?: string;
}

export const Breadcrumbs: React.FC<BreadcrumbsProps> = ({ items, className = '' }) => {
  return (
    <nav className={`flex items-center text-sm ${className}`} aria-label="Breadcrumb">
      <ol className="flex items-center space-x-2">
        {items.map((item, index) => {
          const isLast = index === items.length - 1;
          
          return (
            <li key={index} className="flex items-center">
              {index > 0 && (
                <span className="material-symbols-outlined text-text-muted text-lg mx-1">chevron_right</span>
              )}
              
              {item.onClick && !item.isActive ? (
                <button 
                  onClick={item.onClick}
                  className="text-text-muted hover:text-primary font-medium transition-colors"
                >
                  {item.label}
                </button>
              ) : (
                <span className={`font-bold ${item.isActive ? 'text-text-main' : 'text-text-muted'}`}>
                  {item.label}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
};
