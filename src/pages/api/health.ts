import type { APIRoute } from 'astro';
import { DISPLAY_VERSION } from '../../version';

export const GET: APIRoute = () => {
  return new Response(
    JSON.stringify({
      ok: true,
      newsContract: 1,
      version: DISPLAY_VERSION,
      timestamp: Date.now(),
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store, max-age=0',
      },
    }
  );
};
