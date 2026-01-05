/// <reference path="../types.d.ts" />

/**
 * GET /api/domains
 * 
 * Query parameters:
 * - type: 'premium' | 'all' (default: all)
 * - query: search string
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const url = new URL(request.url);
  const type = url.searchParams.get('type');
  const query = url.searchParams.get('query');

  try {
    let sql = "SELECT * FROM domains WHERE 1=1";
    const params: any[] = [];

    if (type === 'premium') {
      sql += " AND isPremium = 1 AND status = 'available'";
    }

    if (query) {
      sql += " AND (name LIKE ? OR description LIKE ?)";
      params.push(`%${query}%`);
      params.push(`%${query}%`);
    }

    sql += " LIMIT 50";

    const { results } = await env.DB.prepare(sql).bind(...params).all();

    // SQLite returns 0/1 for booleans, map them to true/false for Frontend consistency
    const mappedResults = results.map((row: any) => ({
      ...row,
      isPremium: Boolean(row.isPremium)
    }));

    return new Response(JSON.stringify(mappedResults), {
      headers: { 'Content-Type': 'application/json' }
    });

  } catch (e: any) {
    return new Response(JSON.stringify({ error: e.message, hint: "Did you create the 'domains' table in D1?" }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
};
