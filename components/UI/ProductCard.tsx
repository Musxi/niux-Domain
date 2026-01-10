
import React from 'react';
import { DomainListing } from '../../types';
import { useLanguage } from '../../contexts/LanguageContext';
import { Skeleton } from './Skeleton';

interface ProductCardProps {
  product: DomainListing;
}

export const ProductCard: React.FC<ProductCardProps> = ({ product }) => {
  const { t } = useLanguage();
  
  if (!product.isMarketplaceListed) return null;

  const isNegotiable = product.listingType === 'negotiate';
  const displayPrice = product.salePrice ?? product.price ?? 0;

  return (
    <div className="group relative flex flex-col rounded-xl overflow-hidden border border-border bg-surface hover:-translate-y-1 hover:border-primary hover:shadow-xl hover:shadow-primary/10 transition-all duration-300 cursor-pointer">
      <div className={`h-24 bg-gradient-to-br ${product.gradientClass} relative overflow-hidden`}>
        <div className="absolute inset-0 bg-[url('https://www.transparenttextures.com/patterns/cubes.png')] opacity-20"></div>
      </div>
      
      <div className="px-5 pt-0 pb-5 flex-1 flex flex-col">
        <div className="size-14 rounded-xl border-4 border-surface bg-gray-900 -mt-7 mb-3 flex items-center justify-center text-white shadow-sm z-10 transition-colors">
          {product.logoUrl ? (
             <img src={product.logoUrl} alt="logo" className="size-full object-cover rounded-lg" />
          ) : (
             <span className="font-bold text-xl">{product.letter}</span>
          )}
        </div>
        
        <div className="flex justify-between items-start mb-2">
          <div>
            <h3 className="text-text-main font-bold text-lg">{product.fullAddress}</h3>
            <p className="text-xs text-text-muted mt-1 line-clamp-2">{product.description}</p>
          </div>
        </div>
        
        <div className="mt-auto pt-4 flex items-center justify-between border-t border-border">
          <div className="flex flex-col">
            <span className="text-[10px] uppercase font-bold text-text-muted tracking-wider">{t.common.price}</span>
            <span className={`font-bold ${isNegotiable ? 'text-primary text-sm' : 'text-text-main'}`}>
               {isNegotiable ? t.common.negotiable : `$${displayPrice.toLocaleString()}`}
            </span>
          </div>
          <button 
            className={`px-3 py-1.5 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
              isNegotiable 
                ? 'bg-gray-100 text-gray-900 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-100 dark:hover:bg-gray-700' 
                : 'bg-primary/10 text-primary hover:bg-primary hover:text-white'
            }`}
          >
            {isNegotiable ? t.common.inquire : t.common.viewDetails}
          </button>
        </div>
      </div>
    </div>
  );
};

export const ProductCardSkeleton: React.FC = () => {
  return (
    <div className="flex flex-col rounded-xl overflow-hidden border border-border bg-surface h-[260px]">
      {/* Banner Skeleton */}
      <Skeleton className="h-24 w-full rounded-none" />
      
      <div className="px-5 pt-0 pb-5 flex-1 flex flex-col">
        {/* Logo Skeleton */}
        <div className="size-14 -mt-7 mb-3 z-10 p-1 bg-surface rounded-xl">
           <Skeleton variant="rectangular" className="size-full rounded-lg" />
        </div>
        
        {/* Text Skeleton */}
        <div className="mb-4 space-y-2">
          <Skeleton variant="text" className="w-3/4 h-6" />
          <Skeleton variant="text" className="w-full h-3" />
          <Skeleton variant="text" className="w-1/2 h-3" />
        </div>
        
        {/* Footer Skeleton */}
        <div className="mt-auto pt-4 flex items-center justify-between border-t border-border">
          <div className="flex flex-col gap-1 w-20">
            <Skeleton variant="text" className="w-8 h-2" />
            <Skeleton variant="text" className="w-16 h-4" />
          </div>
          <Skeleton variant="rectangular" width={80} height={32} />
        </div>
      </div>
    </div>
  );
};
