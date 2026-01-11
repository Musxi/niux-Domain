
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
    <div className="group relative flex flex-col rounded-2xl overflow-hidden bg-surface border border-border hover:border-primary/50 transition-all duration-300 hover:shadow-2xl hover:shadow-primary/5 hover:-translate-y-1">
      
      {/* Visual Header */}
      <div className={`h-32 bg-gradient-to-br ${product.gradientClass} relative overflow-hidden`}>
        <div className="absolute inset-0 bg-[url('https://www.transparenttextures.com/patterns/cubes.png')] opacity-30 mix-blend-overlay"></div>
        
        {/* Badges */}
        <div className="absolute top-3 right-3 flex gap-2">
            {product.isPremium && (
                <span className="px-2 py-1 rounded-md bg-black/30 backdrop-blur-md text-white text-[10px] font-bold uppercase tracking-wider border border-white/10">
                    Premium
                </span>
            )}
            <span className="px-2 py-1 rounded-md bg-surface/90 backdrop-blur-md text-text-main text-[10px] font-bold uppercase tracking-wider shadow-sm">
                {product.tld || '.niux.com'}
            </span>
        </div>
      </div>
      
      {/* Content Body */}
      <div className="px-5 pb-5 flex-1 flex flex-col relative">
        
        {/* Floating Logo/Icon */}
        <div className="size-14 rounded-xl border-4 border-surface bg-background -mt-7 mb-3 flex items-center justify-center text-text-main shadow-lg z-10 transition-transform group-hover:scale-110 duration-300">
          {product.logoUrl ? (
             <img src={product.logoUrl} alt="logo" className="size-full object-cover rounded-lg" />
          ) : (
             <span className="font-black text-2xl bg-clip-text text-transparent bg-gradient-to-br from-primary to-purple-500">
                {product.letter}
             </span>
          )}
        </div>
        
        {/* Domain Name */}
        <div className="mb-3">
          <h3 className="text-text-main font-bold text-xl tracking-tight leading-none group-hover:text-primary transition-colors truncate">
              {product.name}
              <span className="text-text-muted font-normal text-lg">{product.tld || '.niux.com'}</span>
          </h3>
          <p className="text-xs text-text-muted mt-2 line-clamp-2 h-8 leading-relaxed opacity-80">
            {product.description || "Premium Web3 Identity available for instant acquisition."}
          </p>
        </div>
        
        {/* Footer / Price Action */}
        <div className="mt-auto pt-4 flex items-center justify-between border-t border-border/50 border-dashed">
          <div className="flex flex-col">
            <span className="text-[10px] uppercase font-bold text-text-muted tracking-wider mb-0.5">{t.common.price}</span>
            <span className={`font-bold text-lg tracking-tight ${isNegotiable ? 'text-text-muted' : 'text-text-main'}`}>
               {isNegotiable ? t.common.negotiable : `$${displayPrice.toLocaleString()}`}
            </span>
          </div>
          
          <button 
            className={`
                h-9 px-4 rounded-lg text-sm font-bold transition-all whitespace-nowrap shadow-sm
                ${isNegotiable 
                    ? 'bg-surface border border-border text-text-main hover:bg-background' 
                    : 'bg-primary text-white hover:bg-blue-600 hover:shadow-blue-500/20 border border-transparent'}
            `}
          >
            {isNegotiable ? t.common.inquire : t.common.buyNow}
          </button>
        </div>
      </div>
    </div>
  );
};

export const ProductCardSkeleton: React.FC = () => {
  return (
    <div className="flex flex-col rounded-2xl overflow-hidden border border-border bg-surface h-[300px]">
      <Skeleton className="h-32 w-full rounded-none" />
      <div className="px-5 pb-5 flex-1 flex flex-col">
        <div className="size-14 -mt-7 mb-3 z-10 p-1 bg-surface rounded-xl">
           <Skeleton variant="rectangular" className="size-full rounded-lg" />
        </div>
        <div className="mb-4 space-y-2">
          <Skeleton variant="text" className="w-3/4 h-8" />
          <Skeleton variant="text" className="w-full h-4" />
        </div>
        <div className="mt-auto pt-4 flex items-center justify-between border-t border-border">
          <div className="flex flex-col gap-1 w-20">
            <Skeleton variant="text" className="w-10 h-3" />
            <Skeleton variant="text" className="w-16 h-5" />
          </div>
          <Skeleton variant="rectangular" width={90} height={36} />
        </div>
      </div>
    </div>
  );
};
