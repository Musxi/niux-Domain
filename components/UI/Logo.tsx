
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
                className={`${size === 'sm' ? 'h-6' : size === 'lg' ? 'h-12' : size === 'xl' ? 'h-20' : 'h-8'} w-auto rounded-lg object-contain`} 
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
      
      {/* 3D Icon Container */}
      {/* Added filter drop-shadow for extra pop off the page */}
      <div className={`relative ${s.box} flex-shrink-0 filter drop-shadow-xl transition-transform duration-500 ease-out group-hover:scale-110 group-hover:-rotate-3`}>
         <svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" className="w-full h-full overflow-visible">
            <defs>
                {/* --- LIGHTING PRESETS --- */}
                
                {/* 1. TOP FACES (Highlight - Direct Light from Top-Right) */}
                <linearGradient id="blue-top" x1="0%" y1="0%" x2="0%" y2="100%">
                    <stop offset="0%" stopColor="#bfdbfe" /> {/* Blue-200 */}
                    <stop offset="100%" stopColor="#60a5fa" /> {/* Blue-400 */}
                </linearGradient>
                <linearGradient id="purple-top" x1="0%" y1="0%" x2="0%" y2="100%">
                    <stop offset="0%" stopColor="#e9d5ff" /> {/* Purple-200 */}
                    <stop offset="100%" stopColor="#c084fc" /> {/* Purple-400 */}
                </linearGradient>

                {/* 2. FRONT FACES (Main Body Color) */}
                <linearGradient id="blue-front" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#3b82f6" /> {/* Blue-500 */}
                    <stop offset="100%" stopColor="#2563eb" /> {/* Blue-600 */}
                </linearGradient>
                <linearGradient id="purple-front" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#a855f7" /> {/* Purple-500 */}
                    <stop offset="100%" stopColor="#9333ea" /> {/* Purple-600 */}
                </linearGradient>

                {/* 3. SIDE/DEPTH FACES (Shadow - Darkest) */}
                <linearGradient id="blue-side" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#1e40af" /> {/* Blue-800 */}
                    <stop offset="100%" stopColor="#1e3a8a" /> {/* Blue-900 */}
                </linearGradient>
                <linearGradient id="purple-side" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#6b21a8" /> {/* Purple-800 */}
                    <stop offset="100%" stopColor="#581c87" /> {/* Purple-900 */}
                </linearGradient>
            </defs>

            {/* 
                GEOMETRY:
                - Base Grid: 64x64
                - Perspective Vector: (10, -8) -> Very strong 45deg-ish extrusion to top-right
            */}
            
            <g transform="translate(0, 4)"> {/* Shift down slightly to fit the tall perspective */}
                
                {/* === LAYER 1: The 'X' Cross Beam (Purple) - BACKGROUND === */}
                {/* Goes from Bottom-Left (12, 48) to Top-Right (44, 16) */}
                
                {/* X-Beam: Depth Face (Top/Right Thickness) */}
                {/* Top Face of X */}
                <path d="M 44 16 L 54 8 L 54 16 L 44 24 Z" fill="url(#purple-top)" />
                {/* Right Face of X */}
                <path d="M 44 24 L 54 16 L 54 24 L 44 32 Z" fill="url(#purple-side)" opacity="0.9" />
                
                {/* X-Beam: Front Face */}
                <path d="M 12 48 L 44 16 L 44 24 L 12 56 Z" fill="url(#purple-front)" />


                {/* === LAYER 2: Right Column (Blue) - MIDDLE === */}
                
                {/* Right Col: Depth (Top) */}
                <path d="M 40 16 L 50 8 L 62 8 L 52 16 Z" fill="url(#blue-top)" />
                {/* Right Col: Depth (Right Side) */}
                <path d="M 52 16 L 62 8 L 62 48 L 52 56 Z" fill="url(#blue-side)" />
                {/* Right Col: Front Face */}
                <path d="M 40 16 L 52 16 L 52 56 L 40 56 Z" fill="url(#blue-front)" />


                {/* === LAYER 3: Left Column (Blue) - FRONT === */}
                
                {/* Left Col: Depth (Top) */}
                <path d="M 4 16 L 14 8 L 26 8 L 16 16 Z" fill="url(#blue-top)" />
                {/* Left Col: Depth (Right Side - Only visible at top) */}
                <path d="M 16 16 L 26 8 L 26 24 L 16 32 Z" fill="url(#blue-side)" />
                {/* Left Col: Front Face */}
                <path d="M 4 16 L 16 16 L 16 56 L 4 56 Z" fill="url(#blue-front)" />


                {/* === LAYER 4: The 'N' Diagonal (Blue) - FOREGROUND CONNECT === */}
                {/* Connects Left-Top-Inner (16, 16) to Right-Bottom-Inner (40, 56) */}
                
                {/* N-Beam: Depth (Top/Side) - Makes it look thick */}
                <path d="M 16 16 L 26 8 L 50 48 L 40 56 Z" fill="url(#blue-side)" opacity="0.6" />
                
                {/* N-Beam: Front Face */}
                <path d="M 16 16 L 28 16 L 40 56 L 28 56 Z" fill="url(#blue-front)" />
                
                {/* Highlighting the edges for sharper 3D look */}
                <path d="M 16 16 L 28 16" stroke="rgba(255,255,255,0.4)" strokeWidth="1" />
                <path d="M 4 16 L 16 16" stroke="rgba(255,255,255,0.4)" strokeWidth="1" />
                <path d="M 40 16 L 52 16" stroke="rgba(255,255,255,0.4)" strokeWidth="1" />

            </g>
         </svg>
      </div>
      
      {/* The Text - With improved gradient matching the logo */}
      {showText && (
        <div className={`font-black text-text-main ${s.text} flex items-center leading-none group-hover:text-primary transition-colors duration-300`}>
          {isNiux ? (
             <div className="flex items-center tracking-tighter">
               <span>Niu</span>
               <span className="text-transparent bg-clip-text bg-gradient-to-br from-[#3b82f6] to-[#d946ef] relative inline-block ml-px filter drop-shadow-sm transform group-hover:skew-x-[-10deg] transition-transform duration-300">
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
