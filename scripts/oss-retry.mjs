import { setTimeout as wait } from 'node:timers/promises';

export async function readStage(path, request, pause = wait) {
  for (let attempt = 1; attempt <= 6; attempt++) {
    let status = 503;
    let delay = 3000 * attempt;
    try {
      const response = await request();
      status = response.status;
      if (status === 200) {
        const data = await response.json();
        if (!path.endsWith('/stats/commit_activity') || Array.isArray(data)) return { status, data };
        status = 502;
      } else {
        const retry = response.headers.get('retry-after');
        if (retry) {
          const ms = /^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - Date.now();
          if (!Number.isNaN(ms)) delay = Math.max(delay, ms);
        }
        await response.body?.cancel();
      }
    } catch (error) {
      status = error.name === 'TimeoutError' ? 504 : 502;
    }
    // GitHub may still be computing repository statistics after the short retries.
    const computing = status === 202 && path.endsWith('/stats/commit_activity');
    if (computing && attempt >= 4) delay = Math.max(delay, 15000);
    const again = attempt < (computing ? 6 : 4) && delay <= 15000 &&
      (status === 202 || status === 408 || status === 429 || status >= 500);
    console.error('GitHub', path, status, 'attempt', attempt, again ? 'retry' : 'failed');
    if (!again) return { status };
    await pause(delay);
  }
}
