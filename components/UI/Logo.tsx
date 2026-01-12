
import React from 'react';
import { useConfig } from '../../contexts/ConfigContext';

interface LogoProps {
  className?: string;
  showText?: boolean;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

export const Logo: React.FC<LogoProps> = ({ className = '', showText = true, size = 'md' }) => {
  const { config } = useConfig();
  
  const siteName = config.branding.siteName || 'NiuX';
  const logoUrl = config.branding.logoUrl;

  // Size Configuration
  const sizes = {
    sm: { box: 'size-8', text: 'text-sm' },
    md: { box: 'size-10', text: 'text-xl' },
    lg: { box: 'size-16', text: 'text-3xl' },
    xl: { box: 'size-24', text: 'text-5xl' },
  };
  
  const s = sizes[size];

  // 1. Image Mode (Priority)
  if (logoUrl) {
      return (
          <div className={`flex items-center gap-3 ${className}`}>
              <img 
                src={logoUrl} 
                alt={siteName} 
                className={`${s.box} rounded-full object-cover border-2 border-surface shadow-sm`} 
              />
              {showText && (
                <span className={`font-black text-text-main tracking-tight ${s.text}`}>
                  {siteName}
                </span>
              )}
          </div>
      );
  }

  const isNiux = siteName.toLowerCase().includes('niux');
  
  return (
    <div className={`flex items-center gap-3 select-none group ${className}`}>
      
      {/* 
          Logo Icon: Circular Token Style 
          Refined SVG for better visibility of "X" and 3D effect
      */}
      <div className={`
        relative ${s.box} flex-shrink-0 
        rounded-full 
        bg-gradient-to-br from-[#137fec] to-[#a855f7] 
        shadow-lg shadow-primary/20 
        flex items-center justify-center 
        overflow-hidden
        transition-transform duration-500 ease-out group-hover:scale-110 group-hover:rotate-3
      `}>
         
         {/* Inner Ring/Glow for depth */}
         <div className="absolute inset-[2px] rounded-full border border-white/20 opacity-50"></div>
         
         {/* Deep background X hint (The 'X' cuts through the token) */}
         <div className="absolute inset-0 flex items-center justify-center opacity-30 mix-blend-overlay">
            <div className="w-[120%] h-[15%] bg-black rotate-45 absolute blur-sm"></div>
            <div className="w-[120%] h-[15%] bg-black -rotate-45 absolute blur-sm"></div>
         </div>

         <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_30%,rgba(255,255,255,0.4),transparent)]"></div>

         {/* The Glyph - Scaled down slightly to fit comfortably in the circle */}
         <div className="w-[65%] h-[65%] relative z-10 drop-shadow-[0_4px_4px_rgba(0,0,0,0.3)]">
             <svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" className="w-full h-full overflow-visible">
                <defs>
                    <linearGradient id="white-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor="#ffffff" />
                        <stop offset="100%" stopColor="#cbd5e1" />
                    </linearGradient>
                    <filter id="inset-shadow">
                        <feOffset dx="0" dy="1" />
                        <feGaussianBlur stdDeviation="1" result="offset-blur" />
                        <feComposite operator="out" in="SourceGraphic" in2="offset-blur" result="inverse" />
                        <feFlood floodColor="black" floodOpacity="0.5" result="color" />
                        <feComposite operator="in" in="color" in2="inverse" result="shadow" />
                        <feComposite operator="over" in="shadow" in2="SourceGraphic" /> 
                    </filter>
                </defs>
                
                {/* 
                   Constructing the "N" which implies an "X" in the negative space or structure.
                   Enhanced geometry for 3D pop.
                */}
                <g transform="translate(0, 2)">
                    {/* Left Pillar */}
                    <path d="M 8 12 L 20 4 L 20 48 L 8 56 Z" fill="url(#white-grad)" stroke="rgba(255,255,255,0.5)" strokeWidth="0.5" />
                    <path d="M 20 4 L 28 4 L 28 48 L 20 48 Z" fill="#94a3b8" /> {/* Side Shadow */}

                    {/* Right Pillar */}
                    <path d="M 44 12 L 56 4 L 56 48 L 44 56 Z" fill="url(#white-grad)" stroke="rgba(255,255,255,0.5)" strokeWidth="0.5" />
                    <path d="M 56 4 L 64 4 L 64 48 L 56 48 Z" fill="#94a3b8" /> {/* Side Shadow */}

                    {/* Diagonal Connector (The Cross) */}
                    <path d="M 20 4 L 44 48 L 56 48 L 32 4 Z" fill="#f8fafc" />
                    <path d="M 32 4 L 32 48" stroke="rgba(0,0,0,0.1)" strokeWidth="1" /> {/* Fold line hint */}
                </g>
             </svg>
         </div>
      </div>
      
      {/* Text */}
      {showText && (
        <div className={`font-black text-text-main ${s.text} flex items-center leading-none group-hover:text-primary transition-colors duration-300`}>
          {isNiux ? (
             <div className="flex items-center tracking-tighter">
               <span>Niu</span>
               <span className="text-transparent bg-clip-text bg-gradient-to-br from-[#137fec] to-[#a855f7] relative inline-block ml-px">
                 X
               </span>
             </div>
          ) : (
             siteName
          )}
        </div>
      )}
    </div>
  );
};
