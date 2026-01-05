
/// <reference path="./types.d.ts" />

export const onRequest: PagesFunction = async (context) => {
  const { request, next } = context;

  // 1. CORS 处理 (Handle Preflight Requests)
  if (request.method === "OPTIONS") {
    return new Response(null, {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
      },
    });
  }

  try {
    // 2. 执行后续逻辑
    const response = await next();
    
    // 3. 为所有响应添加 CORS 头 (方便本地开发调试)
    const newResponse = new Response(response.body, response);
    newResponse.headers.set("Access-Control-Allow-Origin", "*");
    return newResponse;

  } catch (err: any) {
    // 4. 全局错误捕获，防止服务器内部错误详情泄露给客户端
    console.error("Server Error:", err);
    return new Response(JSON.stringify({ error: "Internal Server Error" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
};
