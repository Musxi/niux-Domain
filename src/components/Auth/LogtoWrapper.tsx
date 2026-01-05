
import React, { ReactNode } from 'react';
import { LogtoProvider, LogtoConfig } from '@logto/react';
import { useConfig } from '../../contexts/ConfigContext';

export const LogtoWrapper: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { config } = useConfig();

  // 如果配置不是 logto，或者是 logto 但还没填参数，就直接渲染 children (降级为 Local 模式)
  if (config.authProvider !== 'logto' || !config.logto.appId || !config.logto.endpoint) {
    return <>{children}</>;
  }

  const logtoConfig: LogtoConfig = {
    endpoint: config.logto.endpoint,
    appId: config.logto.appId,
    // 确保你的 Logto Console 里配置了这个 Callback URI
    resources: ['https://api.niux.com'], // 可选：如果你需要 Access Token 访问后端 API
  };

  return (
    <LogtoProvider config={logtoConfig}>
      {children}
    </LogtoProvider>
  );
};
