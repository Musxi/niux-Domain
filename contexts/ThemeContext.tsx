
import React, { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { ThemeMode } from '../types';
import { useConfig } from './ConfigContext';
import { THEME_PRESETS } from '../constants';

interface ThemeContextType {
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  resolvedTheme: string; // The actual applied theme (resolves 'system')
  isDark: boolean; // Computed boolean for convenience
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export const ThemeProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { config } = useConfig();
  
  // Initialize state from localStorage or fallback to system config
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      const stored = localStorage.getItem('niux-theme');
      return (stored as ThemeMode) || 'system';
    } catch {
      return 'system';
    }
  });

  const [resolvedTheme, setResolvedTheme] = useState<string>('dark');
  const [isDark, setIsDark] = useState(true);

  useEffect(() => {
    // Priority: Local Storage -> Config Default -> 'system'
    let activeTheme = theme;
    
    // If user has never set a theme locally, use the admin configured default
    const hasLocalPreference = !!localStorage.getItem('niux-theme');
    if (!hasLocalPreference && config.branding.defaultTheme) {
        activeTheme = config.branding.defaultTheme;
    }

    const applyTheme = (themeName: string) => {
        const root = window.document.documentElement;
        
        // Remove legacy class-based dark mode just in case
        root.classList.remove('dark', 'light');
        
        // Determine if this theme is "dark" or "light" based on definition
        const preset = THEME_PRESETS.find(p => p.id === themeName);
        const isThemeDark = preset?.type === 'dark' || (preset?.type === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
        
        if (isThemeDark) {
            root.classList.add('dark');
            setIsDark(true);
        } else {
            setIsDark(false);
        }

        // Apply data-theme attribute
        root.setAttribute('data-theme', themeName);
        setResolvedTheme(themeName);
    };

    if (activeTheme === 'system') {
        const systemPrefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
        applyTheme(systemPrefersDark ? 'dark' : 'light');
    } else {
        applyTheme(activeTheme);
    }

    // Listener for system changes if mode is system
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (e: MediaQueryListEvent) => {
        if (activeTheme === 'system') {
            applyTheme(e.matches ? 'dark' : 'light');
        }
    };
    
    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);

  }, [theme, config.branding.defaultTheme]);

  const updateTheme = (newTheme: ThemeMode) => {
      setTheme(newTheme);
      localStorage.setItem('niux-theme', newTheme);
  };

  return (
    <ThemeContext.Provider value={{ theme, setTheme: updateTheme, resolvedTheme, isDark }}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};
