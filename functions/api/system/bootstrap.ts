
/// <reference path="../../types.d.ts" />
import { jsonResponse, errorResponse } from "../../utils/security";

/**
 * [后端引导接口]
 * GET /api/system/bootstrap
 * 
 * 功能：
 * 1. 验证 D1 数据库连接是否正常。
 * 2. 返回服务端强制覆盖的配置 (Server-side Config Overrides)。
 * 3. 告知前端环境信息（如 Logto Endpoint）。
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env } = context;

  try {
    // 1. D1 连接性检查 (Health Check)
    // 执行一个最简单的查询来验证 DB 绑定是否生效
    const test = await env.DB.prepare("SELECT 1").first();
    if (!test) throw new Error("D1 connection test failed");

    // 2. 构建服务端配置
    // 在实际生产环境中，你可以在这里查询 'system_settings' 表
    // 将数据库中存储的配置返回给前端，实现“配置下发”
    
    // 注意：这里返回的是 Partial<SystemConfig>
    const serverConfig: any = {
      // 强制前端使用 D1 模式
      dataProvider: 'd1',
    };

    // 如果环境变量中配置了 Logto，下发给前端
    // 这样前端就不需要硬编码 Logto 地址了
    if (env.LOGTO_ENDPOINT) {
      serverConfig.logto = {
        endpoint: env.LOGTO_ENDPOINT,
        // appId 也可以放在环境变量中，目前暂用占位
        appId: 'configured_via_env' 
        // 注意：我们不返回 redirectUri，因为它是前端基于 location.origin 动态生成的
      };
    }

    return jsonResponse(serverConfig);

  } catch (e: any) {
    console.error("Bootstrap failed:", e);
    // 返回 503 Service Unavailable
    // 前端收到错误后，会自动降级为 Local Mock 模式
    return errorResponse("Backend D1 unavailable", 503);
  }
};
