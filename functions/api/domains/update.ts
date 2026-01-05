/// <reference path="../../types.d.ts" />
import { errorResponse, jsonResponse, Validators } from "../../utils/security";

/**
 * POST /api/domains/update
 * 
 * Payload: { domainId, recordType, value, ttl }
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  // 1. 安全检查：确保是 authenticated 用户 (目前是模拟)
  // 在未来，这里会解码 JWT 并获取 userId
  if (!(await Validators.isAuthenticated(request, env))) {
    // 为了演示方便，目前仅打印日志，实际上应返回 401
    // return errorResponse("Unauthorized", 401);
    console.warn("Unauthenticated request received (Allowed for Demo)");
  }

  // 2. 解析 Body
  let body: any;
  try {
    body = await request.json();
  } catch {
    return errorResponse("Invalid JSON payload");
  }

  const { domainId, recordType, value, ttl } = body;

  // 3. 后端输入验证 (绝不能只信前端)
  if (!Validators.isString(domainId)) return errorResponse("Invalid domainId");
  if (!Validators.isRecordType(recordType)) return errorResponse("Invalid recordType");
  if (!Validators.isString(value, 1, 500)) return errorResponse("Invalid value");
  if (!Validators.isNumber(ttl) || ttl < 60) return errorResponse("TTL must be at least 60");

  try {
    // 4. 防止 SQL 注入
    // 使用 bind (?) 必须是 D1 操作的标准姿势
    // 检查该域名是否属于当前用户 (模拟: 假设所有权检查通过)
    
    // 检查记录是否存在
    const existing = await env.DB.prepare(
      "SELECT id FROM domain_records WHERE domain_id = ? AND type = ?"
    ).bind(domainId, recordType).first();

    if (existing) {
      // 更新
      await env.DB.prepare(
        "UPDATE domain_records SET value = ?, ttl = ?, updated_at = CURRENT_TIMESTAMP WHERE domain_id = ? AND type = ?"
      ).bind(value, ttl, domainId, recordType).run();
    } else {
      // 插入
      await env.DB.prepare(
        "INSERT INTO domain_records (domain_id, type, value, ttl) VALUES (?, ?, ?, ?)"
      ).bind(domainId, recordType, value, ttl).run();
    }

    return jsonResponse({ success: true, message: "Configuration saved" });

  } catch (e: any) {
    console.error(e);
    return errorResponse("Database operation failed", 500);
  }
};