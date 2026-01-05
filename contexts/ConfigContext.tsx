
import React, { createContext, useContext, useState, ReactNode } from 'react';
import { SystemConfig } from '../types';

interface ConfigContextType {
  config: SystemConfig;
  updateConfig: (newConfig: SystemConfig) => void;
  toggleModule: (path: string, value: boolean) => void;
}

const DEFAULT_CONFIG: SystemConfig = {
  authProvider: 'local',
  dataProvider: 'local', // Default to Mock Data
  logto: {
    endpoint: 'https://<your-tenant-id>.logto.app/',
    appId: '',
    redirectUri: 'https://niux.com/callback'
  },
  d1: {
    apiBaseUrl: 'https://api.niux.com',
    databaseId: '',
  },
  // Default Branding
  branding: {
    siteName: "牛科思 (Niux)",
    logoUrl: "", // Empty means use default icon/text
    slogan: "这是你见过最牛叉的域名",
    subSlogan: "立即锁定你的专属子域名。加入Web3顶级去中心化身份交易市场。",
    copyright: "© 2024 Niux Inc."
  },
  // Default Rights Configuration
  plans: {
    free: {
      maxDomainsPerUser: 3,
      allowedRecordTypes: ['REDIRECT'], // Only Redirects
      supportLevel: 'basic'
    },
    pro: {
      maxDomainsPerUser: -1, // Unlimited
      allowedRecordTypes: ['REDIRECT', 'A', 'CNAME', 'MX', 'TXT', 'NS'], // All
      supportLevel: 'priority'
    }
  },
  modules: {
    domainSearch: true,
    marketplace: true,
    stats: {
      totalRegistered: true,
      volumeTraded: true,
      avgPrice: true,
    },
  },
};

const ConfigContext = createContext<ConfigContextType | undefined>(undefined);

export const ConfigProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [config, setConfig] = useState<SystemConfig>(DEFAULT_CONFIG);

  const updateConfig = (newConfig: SystemConfig) => {
    setConfig(newConfig);
  };

  const toggleModule = (path: string, value: boolean) => {
    // Helper to deeply update state based on path string
    setConfig(prev => {
        const next = { ...prev };
        if (path.startsWith('modules.stats.')) {
            const key = path.split('.')[2] as keyof typeof prev.modules.stats;
            next.modules.stats = { ...prev.modules.stats, [key]: value };
        } else if (path === 'modules.domainSearch') {
            next.modules.domainSearch = value;
        } else if (path === 'modules.marketplace') {
            next.modules.marketplace = value;
        }
        return next;
    });
  };

  return (
    <ConfigContext.Provider value={{ config, updateConfig, toggleModule }}>
      {children}
    </ConfigContext.Provider>
  );
};

export const useConfig = () => {
  const context = useContext(ConfigContext);
  if (!context) {
    throw new Error('useConfig must be used within a ConfigProvider');
  }
  return context;
};
