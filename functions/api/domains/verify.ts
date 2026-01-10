
/// <reference path="../../types.d.ts" />
import { jsonResponse, errorResponse } from "../../utils/security";

/**
 * GET /api/domains/verify
 * 
 * 功能：
 * 真正的 DNS 验证接口。
 * 使用 Cloudflare DoH (DNS over HTTPS) 查询域名的解析状态。
 * 
 * Params:
 * - domain: 需要验证的域名 (例如: vip.niux.com)
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request } = context;
  const url = new URL(request.url);
  const domain = url.searchParams.get('domain');
  
  if (!domain) return errorResponse("Missing domain parameter");

  // 验证域名格式
  const domainRegex = /^[a-zA-Z0-9][a-zA-Z0-9-]{1,61}[a-zA-Z0-9](?:\.[a-zA-Z]{2,})+$/;
  if (!domainRegex.test(domain)) {
    return errorResponse("Invalid domain format");
  }

  try {
    // 使用 Cloudflare 的公共 DoH 服务查询 A 记录
    // 这代表了“全球 DNS 是否已生效”
    const dohUrl = `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=A`;
    
    const response = await fetch(dohUrl, {
      headers: { 'Accept': 'application/dns-json' }
    });
    
    if (!response.ok) {
      throw new Error(`DoH query failed: ${response.status}`);
    }

    const data: any = await response.json();
    
    // Status 0 = NOERROR (解析成功)
    // Status 3 = NXDOMAIN (域名不存在)
    // Answer 数组存在则表示有记录
    const hasRecords = data.Status === 0 && data.Answer && data.Answer.length > 0;
    
    // 此外，我们也可以检查 CNAME
    let isCnameValid = false;
    if (!hasRecords) {
        const cnameRes = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=CNAME`, {
            headers: { 'Accept': 'application/dns-json' }
        });
        const cnameData: any = await cnameRes.json();
        isCnameValid = cnameData.Status === 0 && cnameData.Answer && cnameData.Answer.length > 0;
    }

    const status = (hasRecords || isCnameValid) ? 'verified' : 'failed';

    return jsonResponse({
      status,
      domain,
      dns_data: data.Answer || [], // 返回具体的解析记录供调试
      checked_at: new Date().toISOString()
    });

  } catch (e: any) {
    console.error("DNS Verify Error:", e);
    // 网络错误或 DoH 服务不可用时返回 pending，提示用户稍后重试
    return jsonResponse({ status: 'pending', error: e.message });
  }
};
