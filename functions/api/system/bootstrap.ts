
/// <reference path="../../types.d.ts" />
import { jsonResponse, errorResponse } from "../../utils/security";

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env } = context;

  try {
    // 1. D1 Health Check & Config Load
    // Try to get dynamic config stored in DB
    let dbConfig: any = {};
    try {
      const record = await env.DB.prepare("SELECT value FROM system_settings WHERE key = 'config'").first<{ value: string }>();
      if (record && record.value) {
        dbConfig = JSON.parse(record.value);
      }
    } catch (e) {
      console.warn("Failed to load config from D1 (Table might not exist yet):", e);
    }

    // 2. Build Final Config
    // Priority: D1 (DB) > Environment Variables > Default (Frontend)
    const finalConfig: any = {
      ...dbConfig,
      // Force D1 provider if we are successfully running on the backend
      dataProvider: 'd1', 
    };

    // 3. Inject Logto Env Vars (Fallback or Override)
    // If DB has empty Logto config, but Env has it, use Env.
    if (!finalConfig.logto) {
       finalConfig.logto = {};
    }

    // If Env var exists, it acts as a safe default or override if DB is empty
    if (env.LOGTO_ENDPOINT && !finalConfig.logto.endpoint) {
      finalConfig.logto.endpoint = env.LOGTO_ENDPOINT;
      finalConfig.logto.appId = 'configured_via_env'; 
    }

    return jsonResponse(finalConfig);

  } catch (e: any) {
    console.error("Bootstrap failed:", e);
    return errorResponse("Backend D1 unavailable", 503);
  }
};
