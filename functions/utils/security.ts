
/// <reference path="../types.d.ts" />

// 标准化 API 响应格式
export const jsonResponse = (data: any, status = 200) => {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*', 
    },
  });
};

export const errorResponse = (message: string, status = 400) => {
  return jsonResponse({ success: false, error: message }, status);
};

export const Validators = {
  isString: (val: any, min = 1, max = 255) => 
    typeof val === 'string' && val.length >= min && val.length <= max,
  
  isNumber: (val: any) => typeof val === 'number' && !isNaN(val),
  
  isRecordType: (val: any) => 
    ['REDIRECT', 'A', 'CNAME', 'MX', 'TXT', 'NS'].includes(val),

  /**
   * 零依赖 JWT 验证 (Zero-Dependency Auth)
   * 
   * 由于不能安装 'jose' 等库，我们采用 "UserInfo 校验法"。
   * 我们拿着前端传来的 Access Token，去请求 Logto 的用户信息接口。
   * 如果 Logto 返回 200 OK，说明 Token 是有效的。
   */
  isAuthenticated: async (request: Request, env: Env | any) => {
    const authHeader = request.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) return false;

    const token = authHeader.split(' ')[1];

    // 1. 本地/Mock 模式后门
    if (token.startsWith('mock_token_')) {
      return {
        sub: 'mock_user_id',
        role: 'admin' 
      };
    }

    // 2. 生产环境：在线验证 (Online Verification)
    // 这种方式不需要本地 npm 依赖，利用 Cloudflare 原生 fetch
    // 你必须在 Cloudflare Pages 后台设置环境变量: LOGTO_ENDPOINT
    // 或者在此处硬编码 (不推荐，但为了演示可行性)
    const LOGTO_ENDPOINT = env.LOGTO_ENDPOINT || 'https://your-tenant-id.logto.app'; 

    try {
      // 这里的 /oidc/me 是标准的 OIDC UserInfo 端点
      const userRes = await fetch(`${LOGTO_ENDPOINT}/oidc/me`, {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });

      if (!userRes.ok) {
        console.error("Logto validation failed:", userRes.status);
        return false;
      }

      const userInfo: any = await userRes.json();
      return {
        sub: userInfo.sub,
        // 这里可以将 Logto 的 userInfo 映射为我们需要的 payload 格式
        role: userInfo.roles ? userInfo.roles[0] : 'user' 
      };

    } catch (e) {
      console.error("Auth Fetch Error:", e);
      return false;
    }
  }
};
