
/// <reference path="../../types.d.ts" />
import { jsonResponse, errorResponse, Validators } from "../../utils/security";

/**
 * POST /api/system/update
 * Body: SystemConfig object
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  // 1. Security Check (Admin Only)
  const auth = await Validators.isAuthenticated(request, env);
  if (!auth || auth.role !== 'admin') {
    return errorResponse("Unauthorized: Admin access required", 401);
  }

  try {
    const newConfig = await request.json();

    // 2. Save to D1
    // We store the entire config object as a JSON string under key 'config'
    await env.DB.prepare(
      "INSERT INTO system_settings (key, value, updated_at) VALUES ('config', ?, CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at"
    ).bind(JSON.stringify(newConfig)).run();

    return jsonResponse({ success: true, message: "System configuration updated" });
  } catch (e: any) {
    console.error("Config update failed:", e);
    return errorResponse("Failed to save configuration", 500);
  }
};
