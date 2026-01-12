
import React, { createContext, useContext, useState, ReactNode, useEffect } from 'react';
import { SystemConfig } from '../types';
import { SystemService } from '../services/systemService';
import { LoadingOverlay } from '../components/UI/Loading';

interface ConfigContextType {
  config: SystemConfig;
  updateConfig: (newConfig: SystemConfig) => void;
  toggleModule: (path: string, value: boolean) => void;
  isBootstrapping: boolean;
}

/**
 * [系统配置中心]
 * 核心配置对象 - 修改此处以调整应用默认行为
 * 
 * 架构说明:
 * 1. 认证方式 (Auth Provider): local (模拟) / logto (生产)
 * 2. 数据源 (Data Provider): local (内存Mock) / d1 (Cloudflare D1)
 * 3. 品牌信息 (Branding): 站点名称、Logo、标语
 * 4. 模块开关 (Feature Flags): 控制功能显隐
 */
const DEFAULT_CONFIG: SystemConfig = {
  // [认证与数据源]
  // 默认使用本地 Mock 模式，系统启动时会自动探测 D1 和 Logto
  // 如果探测成功，会自动切换为生产模式 (Hybrid Cloud Mode)
  authProvider: 'local', 
  dataProvider: 'local', 

  // [Logto 身份认证配置]
  // 请在 Cloudflare Pages 环境变量中配置 LOGTO_ENDPOINT
  logto: {
    endpoint: 'https://example.logto.app/', // 占位符，会被 SystemService 探测逻辑或后端 bootstrap 覆盖
    appId: 'placeholder_id',
    // 自动推导回调地址，适配本地 localhost 与生产环境域名
    redirectUri: typeof window !== 'undefined' ? `${window.location.origin}/callback` : ''
  },

  // [Cloudflare D1 数据库配置]
  d1: {
    apiBaseUrl: '', // 留空则使用同源相对路径 (Cloudflare Pages Functions)，即 /api
    databaseId: '', // 绑定 ID
  },

  // [权益与配额管理]
  plans: {
    free: {
      maxDomainsPerUser: 1,
      allowedRecordTypes: ['REDIRECT'], // 免费用户仅允许 URL 转发
      supportLevel: 'basic'
    },
    pro: {
      maxDomainsPerUser: -1, // 无限制
      allowedRecordTypes: ['REDIRECT', 'A', 'CNAME', 'MX', 'TXT', 'NS'], // 全功能 DNS
      supportLevel: 'priority'
    }
  },

  // [品牌定制]
  branding: {
    siteName: "牛科思 (Niux)",
    logoUrl: "", // 支持 URL 或留空使用默认图标
    slogan: "这是你见过最牛叉的域名",
    subSlogan: "立即锁定你的专属子域名。加入Web3顶级去中心化身份交易市场。",
    copyright: "© 2024 Niux Inc. All rights reserved.",
    defaultTheme: 'dark' // 默认深色模式
  },

  // [功能模块开关]
  modules: {
    domainSearch: true,
    marketplace: true, 
    showcase: true, // NEW: Enable Showcase
    community: true, // NEW: Community Module Enabled by Default
    stats: {
      totalRegistered: true,
      totalUsers: true,
      registrationsToday: true
    }
  }
};

const ConfigContext = createContext<ConfigContextType | undefined>(undefined);

export const ConfigProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [config, setConfig] = useState<SystemConfig>(DEFAULT_CONFIG);
  const [isBootstrapping, setIsBootstrapping] = useState(true);

  // [系统启动逻辑]
  // 应用加载时，尝试连接后端 API 和 Logto
  // 如果连接成功，自动从 Local 模式升级到 Production 模式
  useEffect(() => {
    const initSystem = async () => {
      // 调用探测服务
      const result = await SystemService.bootstrap(DEFAULT_CONFIG);
      
      if (result.isD1Available || result.isLogtoAvailable) {
        console.log(`[System] Cloud services detected. D1: ${result.isD1Available}, Logto: ${result.isLogtoAvailable}`);
        
        setConfig(prev => {
          // 智能合并配置
          // 注意：不能简单使用 ...result.config，因为这会覆盖整个 logto 对象
          // 导致前端计算的 redirectUri 丢失
          const newConfig = { ...prev, ...result.config };
          
          if (result.config.logto) {
            newConfig.logto = {
              ...prev.logto,
              ...result.config.logto,
              // 确保 redirectUri 始终以本地计算的为准（除非服务端强制覆盖）
              redirectUri: prev.logto.redirectUri 
            };
          }
          
          return newConfig;
        });
      } else {
        console.log("[System] Running in Local Mock Mode.");
      }

      // 给予一点延迟以展示加载动画（提升体验），避免闪烁
      setTimeout(() => setIsBootstrapping(false), 800);
    };

    initSystem();
  }, []);

  const updateConfig = (newConfig: SystemConfig) => {
    setConfig(newConfig);
    // 在实际生产中，这里可能需要调用 API 保存配置到数据库
    // UserService.updateSystemConfig(newConfig);
  };

  const toggleModule = (path: string, value: boolean) => {
    // 简单的深层对象更新逻辑 (Deep Update)
    // 实际项目中建议使用 immer 或 lodash/set
    const newConfig = JSON.parse(JSON.stringify(config));
    const parts = path.split('.');
    let current = newConfig;
    for (let i = 0; i < parts.length - 1; i++) {
      current = current[parts[i]];
    }
    current[parts[parts.length - 1]] = value;
    setConfig(newConfig);
  };

  return (
    <ConfigContext.Provider value={{ config, updateConfig, toggleModule, isBootstrapping }}>
      {isBootstrapping && <LoadingOverlay />}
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
