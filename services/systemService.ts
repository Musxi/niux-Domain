
import { SystemConfig } from "../types";

interface BootstrapResult {
  config: Partial<SystemConfig>;
  isD1Available: boolean;
  isLogtoAvailable: boolean;
}

export const SystemService = {
  /**
   * Bootstrap: Load config from Backend
   */
  bootstrap: async (currentConfig: SystemConfig): Promise<BootstrapResult> => {
    let result: BootstrapResult = {
      config: {},
      isD1Available: false,
      isLogtoAvailable: false
    };

    // Step 1: Probe Backend (D1)
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3000);

      const res = await fetch('/api/system/bootstrap', { signal: controller.signal });
      clearTimeout(timeoutId);

      if (res.ok) {
        const remoteConfig = await res.json();
        result.isD1Available = true;
        result.config = { ...result.config, ...remoteConfig, dataProvider: 'd1' };
      } else {
        console.warn("⚠️ Backend probed but returned error. Using Local Mock.");
      }
    } catch (e) {
      console.warn("⚠️ D1 Config not found or API error. Using Local Mock Data.");
    }

    // Step 2: Probe Logto
    const logtoConfig = result.config.logto || currentConfig.logto;
    const logtoEndpoint = logtoConfig?.endpoint;
    
    if (logtoEndpoint && logtoEndpoint !== 'https://example.logto.app/') {
      try {
        const cleanEndpoint = logtoEndpoint.endsWith('/') ? logtoEndpoint.slice(0, -1) : logtoEndpoint;
        const logtoRes = await fetch(`${cleanEndpoint}/oidc/.well-known/openid-configuration`, {
           method: 'GET',
        });
        
        if (logtoRes.ok) {
          result.isLogtoAvailable = true;
          // Only auto-switch provider if we confirmed it works
          if (!result.config.authProvider) {
             result.config = { ...result.config, authProvider: 'logto' };
          }
        }
      } catch (e) {
        console.warn("⚠️ Logto unreachable. Using Mock Auth.");
      }
    }

    return result;
  },

  /**
   * Save Config to Backend (Persistence)
   */
  saveConfig: async (config: SystemConfig): Promise<boolean> => {
    try {
      // Mock token for demo. In production, AuthContext attaches the real Bearer token.
      // This allows the Admin Panel to work in "Local Mock" mode for UI testing,
      // but to actually save to D1, the backend middleware needs to accept the token.
      // See functions/utils/security.ts -> isAuthenticated check.
      const token = localStorage.getItem('niux_access_token') || 'mock_token_admin'; 
      
      const res = await fetch('/api/system/update', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}` 
        },
        body: JSON.stringify(config)
      });
      return res.ok;
    } catch (e) {
      console.error("Failed to save system config:", e);
      return false;
    }
  }
};
