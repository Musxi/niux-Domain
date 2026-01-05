
import React, { ReactNode } from 'react';
import { LogtoProvider, LogtoConfig } from '@logto/react';
import { useConfig } from '../../contexts/ConfigContext';

export const LogtoWrapper: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { config } = useConfig();

  // If authProvider is not 'logto' or missing config, render children directly (Local/Mock mode)
  if (config.authProvider !== 'logto' || !config.logto.appId || !config.logto.endpoint) {
    return <>{children}</>;
  }

  const logtoConfig: LogtoConfig = {
    endpoint: config.logto.endpoint,
    appId: config.logto.appId,
    // Ensure this matches your Pages deployment URL in Logto Console
    resources: ['https://api.niux.com'], 
  };

  return (
    <LogtoProvider config={logtoConfig}>
      {children}
    </LogtoProvider>
  );
};
