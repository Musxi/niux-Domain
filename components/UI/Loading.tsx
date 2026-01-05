import React from 'react';
import { useLanguage } from '../../contexts/LanguageContext';

export const LoadingSpinner: React.FC<{ size?: 'sm' | 'md' | 'lg', color?: string }> = ({ size = 'md', color = 'border-primary' }) => {
  const sizes = {
    sm: 'size-4 border-2',
    md: 'size-8 border-3',
    lg: 'size-12 border-4',
  };

  return (
    <div className={`${sizes[size]} rounded-full border-t-transparent ${color} animate-spin`}></div>
  );
};

export const LoadingOverlay: React.FC = () => {
  const { t } = useLanguage();
  
  return (
    <div className="fixed inset-0 z-[120] bg-surface/80 backdrop-blur-md flex flex-col items-center justify-center animate-in fade-in duration-300">
      <LoadingSpinner size="lg" />
      <p className="mt-4 text-text-muted font-medium animate-pulse">{t.common.loading}</p>
    </div>
  );
};