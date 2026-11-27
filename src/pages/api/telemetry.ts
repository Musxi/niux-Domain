import type { APIRoute } from 'astro';
import { ServerStore } from '../../lib/server/store';
import { buildNetworkTelemetrySnapshot } from '../../lib/telemetry';

export const GET: APIRoute = async ({ locals }) => {
  const [stats, zones, dnsGlobal] = await Promise.all([
    ServerStore.getStats(locals.env),
    ServerStore.getZones(locals.env),
    ServerStore.getGlobalDnsRecords(locals.env),
  ]);

  const activeZones = zones.filter((z) => z.allowRegistration).length;
  const snapshot = buildNetworkTelemetrySnapshot({
    totalRegistered: stats.totalRegistered,
    registrationsToday: stats.registrationsToday,
    activeZones: Math.max(1, activeZones),
    syncedRecords: dnsGlobal.summary.synced,
    nowMs: Date.now(),
  });

  return new Response(JSON.stringify(snapshot), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, max-age=0',
    },
  });
};
