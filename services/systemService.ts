
import { SystemConfig } from "../types";

interface BootstrapResult {
  config: Partial<SystemConfig>;
  isD1Available: boolean;
  isLogtoAvailable: boolean;
}

export const SystemService = {
  /**
   * [系统引导与探测服务]
   * 
   * 混合云架构核心逻辑：
   * 1. 尝试连接后端 API (Cloudflare Pages Functions + D1)
   * 2. 如果后端连通，则尝试获取服务端配置 (Config Override)
   * 3. 探测 Logto 身份认证服务是否可达
   * 
   * 目的：确保在本地开发（无后端）时自动降级为 Mock 模式，而在生产环境自动启用真实服务。
   */
  bootstrap: async (currentConfig: SystemConfig): Promise<BootstrapResult> => {
    let result: BootstrapResult = {
      config: {},
      isD1Available: false,
      isLogtoAvailable: false
    };

    // 步骤 1: 探测后端 (D1)
    try {
      // 设置超时控制，防止在本地无后端时页面卡死
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3000);

      // 请求后端 Bootstrap 接口
      // 注意：使用相对路径 '/api/...'，在 Pages 环境下会自动路由到 Functions
      const res = await fetch('/api/system/bootstrap', { signal: controller.signal });
      clearTimeout(timeoutId);

      if (res.ok) {
        const remoteConfig = await res.json();
        result.isD1Available = true;
        // 覆盖本地默认配置：一旦后端连通，强制使用 D1 数据源
        result.config = { ...result.config, ...remoteConfig, dataProvider: 'd1' };
      } else {
        console.warn("⚠️ Backend probed but returned error. Using Local Mock.");
      }
    } catch (e) {
      // 网络错误通常意味着我们在本地开发，且没有启动 `wrangler pages dev`
      console.warn("⚠️ D1 Config not found or API error. Using Local Mock Data.");
    }

    // 步骤 2: 探测 Logto (身份认证)
    // 优先使用服务端下发的 Logto Endpoint，其次使用本地配置
    // 如果 result.config.logto 存在，说明 D1 已经返回了 Logto 配置
    const logtoConfig = result.config.logto || currentConfig.logto;
    const logtoEndpoint = logtoConfig?.endpoint;
    
    if (logtoEndpoint && logtoEndpoint !== 'https://example.logto.app/') {
      try {
        const cleanEndpoint = logtoEndpoint.endsWith('/') ? logtoEndpoint.slice(0, -1) : logtoEndpoint;
        // 尝试访问 OIDC Discovery 端点，这是一个标准的公开接口
        const logtoRes = await fetch(`${cleanEndpoint}/oidc/.well-known/openid-configuration`, {
           method: 'GET',
           // mode: 'no-cors' // 如遇 CORS 问题可开启，但通常 OIDC 端点允许跨域
        });
        
        if (logtoRes.ok) {
          result.isLogtoAvailable = true;
          // 仅更新 authProvider，Logto 的具体配置参数可能已经由后端返回
          result.config = { ...result.config, authProvider: 'logto' };
        } else {
           console.warn("⚠️ Logto endpoint reachable but returned error status.");
        }
      } catch (e) {
        console.warn("⚠️ Logto unreachable. Using Mock Auth.");
      }
    } else {
        // 如果是默认的占位符地址，直接跳过探测
        console.log("Logto endpoint not configured. Skipping probe.");
    }

    return result;
  }
};
