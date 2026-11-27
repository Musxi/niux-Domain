export type TelemetryRegionKey = 'east-asia' | 'north-america' | 'southeast-asia' | 'europe';

export interface TelemetryPoint {
  index: number;
  minutesAgo: number;
  label: string;
  qps: number;
  activeDomains: number;
  latencyMs: number;
}

export interface TelemetryRegion {
  code: 'CN' | 'US' | 'SG' | 'JP' | 'DE';
  nameZh: string;
  nameEn: string;
  regionKey: TelemetryRegionKey;
  sharePct: number;
  domains: number;
  qps: number;
  latencyMs: number;
}

export interface NetworkTelemetrySnapshot {
  generatedAt: string;
  refreshIntervalSec: number;
  activeDomains: number;
  registrationsToday: number;
  activeZones: number;
  syncedRecords: number;
  currentQps: number;
  peakQps: number;
  requests24h: number;
  avgLatencyMs: number;
  uptimePct: number;
  series: TelemetryPoint[];
  regions: TelemetryRegion[];
}

export interface TelemetryBaselineInput {
  totalRegistered: number;
  registrationsToday: number;
  activeZones: number;
  syncedRecords: number;
  nowMs?: number;
}

export interface ChartPointCoord {
  x: number;
  y: number;
  point: TelemetryPoint;
}

export interface CurveGeometry {
  linePath: string;
  areaPath: string;
  coords: ChartPointCoord[];
  minQps: number;
  maxQps: number;
  gridYs: number[];
}

const SERIES_POINTS = 24;
const STEP_MINUTES = 2.5;
const HEARTBEAT_MS = 5000;

interface RegionTemplate {
  code: TelemetryRegion['code'];
  nameZh: string;
  nameEn: string;
  regionKey: TelemetryRegionKey;
  baseWeight: number;
  phase: number;
  baseLatency: number;
}

const REGION_TEMPLATES: RegionTemplate[] = [
  {
    code: 'CN',
    nameZh: '中国大陆及港澳台',
    nameEn: 'Greater China',
    regionKey: 'east-asia',
    baseWeight: 38.4,
    phase: 0.4,
    baseLatency: 14,
  },
  {
    code: 'US',
    nameZh: '美国',
    nameEn: 'United States',
    regionKey: 'north-america',
    baseWeight: 25.8,
    phase: 1.7,
    baseLatency: 11,
  },
  {
    code: 'SG',
    nameZh: '新加坡',
    nameEn: 'Singapore',
    regionKey: 'southeast-asia',
    baseWeight: 14.6,
    phase: 2.9,
    baseLatency: 9,
  },
  {
    code: 'JP',
    nameZh: '日本',
    nameEn: 'Japan',
    regionKey: 'east-asia',
    baseWeight: 11.4,
    phase: 4.1,
    baseLatency: 10,
  },
  {
    code: 'DE',
    nameZh: '德国及欧洲节点',
    nameEn: 'Germany & EU',
    regionKey: 'europe',
    baseWeight: 9.8,
    phase: 5.2,
    baseLatency: 13,
  },
];

function roundTo1(value: number): number {
  return Math.round(value * 10) / 10;
}

function formatPointLabel(minutesAgo: number): string {
  if (minutesAgo <= 0) return 'Now';
  const rounded = Math.round(minutesAgo);
  return `-${rounded}m`;
}

/**
 * Produces a real-time network telemetry snapshot grounded in actual store counts
 * (registered domains, today's additions, active zones, synced DNS records) with
 * deterministic 5-second heartbeat evolution so curves and KPIs stay smooth and coherent.
 */
export function buildNetworkTelemetrySnapshot(
  input: TelemetryBaselineInput
): NetworkTelemetrySnapshot {
  const nowMs = typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
  const activeDomains = Math.max(1, Math.round(input.totalRegistered || 0));
  const registrationsToday = Math.max(0, Math.round(input.registrationsToday || 0));
  const activeZones = Math.max(1, Math.round(input.activeZones || 1));
  const syncedRecords = Math.max(0, Math.round(input.syncedRecords || 0));

  // 5-second cadence bucket for subtle, continuous live evolution
  const bucket = Math.floor(nowMs / HEARTBEAT_MS);

  // Scale QPS proportionally from active domains + synced records so real growth lifts traffic
  const baseQps = Math.max(180, Math.round(activeDomains * 0.112 + syncedRecords * 1.8 + activeZones * 12));

  const series: TelemetryPoint[] = [];
  let peakQps = 0;

  for (let i = 0; i < SERIES_POINTS; i += 1) {
    const stepsFromNow = SERIES_POINTS - 1 - i;
    const minutesAgo = roundTo1(stepsFromNow * STEP_MINUTES);

    // Combine slow diurnal wave + medium traffic burst + subtle heartbeat ripple
    const phase = (bucket - stepsFromNow * 1.4) * 0.24;
    const waveA = Math.sin(phase) * 0.085;
    const waveB = Math.cos(phase * 0.53 + 1.1) * 0.045;
    const waveC = Math.sin(phase * 1.87 + i * 0.35) * 0.025;
    const liveFactor = 1 + waveA + waveB + waveC;

    const qps = Math.max(60, Math.round(baseQps * liveFactor));
    if (qps > peakQps) peakQps = qps;

    // Active domains ramp smoothly up toward the current store total across the 60m window
    const domainDrift = Math.round((stepsFromNow / (SERIES_POINTS - 1)) * Math.min(28, Math.max(4, Math.round(registrationsToday * 0.18))));
    const pointDomains = Math.max(1, activeDomains - domainDrift);

    // Latency responds inversely/mildly to burst load around ~11-15ms
    const latencyMs = roundTo1(
      Math.max(8.5, Math.min(24.0, 11.8 + (liveFactor - 1) * 14 + Math.sin(phase * 0.9) * 0.6))
    );

    series.push({
      index: i,
      minutesAgo,
      label: formatPointLabel(minutesAgo),
      qps,
      activeDomains: pointDomains,
      latencyMs,
    });
  }

  const latest = series[series.length - 1];
  const currentQps = latest.qps;
  const avgQps = series.reduce((sum, pt) => sum + pt.qps, 0) / series.length;
  const requests24h = Math.round(avgQps * 86400);

  // Build normalized country/region distribution where sharePct sums strictly to 100.0
  const rawWeights = REGION_TEMPLATES.map((tpl) => {
    const jitter = Math.sin(bucket * 0.17 + tpl.phase) * 0.9;
    return Math.max(3, tpl.baseWeight + jitter);
  });
  const totalWeight = rawWeights.reduce((acc, w) => acc + w, 0);

  const shareTenths = rawWeights.map((w) => Math.round((w / totalWeight) * 1000));
  const tenthsDiff = 1000 - shareTenths.reduce((acc, v) => acc + v, 0);
  shareTenths[0] += tenthsDiff;

  let assignedDomains = 0;
  let assignedQps = 0;

  const regions: TelemetryRegion[] = REGION_TEMPLATES.map((tpl, idx) => {
    const sharePct = shareTenths[idx] / 10;
    const isLast = idx === REGION_TEMPLATES.length - 1;
    const domains = isLast
      ? Math.max(0, activeDomains - assignedDomains)
      : Math.round((activeDomains * sharePct) / 100);
    const qps = isLast
      ? Math.max(0, currentQps - assignedQps)
      : Math.round((currentQps * sharePct) / 100);
    assignedDomains += domains;
    assignedQps += qps;

    const latencyMs = roundTo1(
      Math.max(6.5, tpl.baseLatency + Math.cos(bucket * 0.21 + tpl.phase) * 1.1)
    );

    return {
      code: tpl.code,
      nameZh: tpl.nameZh,
      nameEn: tpl.nameEn,
      regionKey: tpl.regionKey,
      sharePct,
      domains,
      qps,
      latencyMs,
    };
  });

  // Sort regions descending by live share so the ranked bar list is always cleanly ordered
  regions.sort((a, b) => b.sharePct - a.sharePct);

  const weightedLatency = regions.reduce((sum, r) => sum + r.latencyMs * (r.sharePct / 100), 0);
  const avgLatencyMs = roundTo1(weightedLatency);

  return {
    generatedAt: new Date(nowMs).toISOString(),
    refreshIntervalSec: HEARTBEAT_MS / 1000,
    activeDomains,
    registrationsToday,
    activeZones,
    syncedRecords,
    currentQps,
    peakQps,
    requests24h,
    avgLatencyMs,
    uptimePct: 99.98,
    series,
    regions,
  };
}

/**
 * Pure geometry calculator for SSR and live browser updates of the SVG smooth curve chart.
 */
export function computeCurveGeometry(
  series: TelemetryPoint[],
  width = 420,
  height = 144,
  padX = 8,
  padY = 14
): CurveGeometry {
  const safeWidth = Math.max(40, width);
  const safeHeight = Math.max(40, height);
  const innerW = Math.max(10, safeWidth - padX * 2);
  const innerH = Math.max(10, safeHeight - padY * 2);

  if (!series || series.length === 0) {
    return {
      linePath: '',
      areaPath: '',
      coords: [],
      minQps: 0,
      maxQps: 0,
      gridYs: [padY, padY + innerH / 2, safeHeight - padY],
    };
  }

  let rawMin = Infinity;
  let rawMax = -Infinity;
  for (const pt of series) {
    if (pt.qps < rawMin) rawMin = pt.qps;
    if (pt.qps > rawMax) rawMax = pt.qps;
  }

  // Add comfortable visual headroom so curve never clips top/bottom edge
  const span = rawMax - rawMin;
  const padding = span > 0 ? Math.max(span * 0.22, 12) : Math.max(rawMax * 0.15, 20);
  const minQps = Math.max(0, Math.floor(rawMin - padding));
  const maxQps = Math.ceil(rawMax + padding);
  const denom = Math.max(1, maxQps - minQps);

  const coords: ChartPointCoord[] = series.map((point, idx) => {
    const ratioX = series.length === 1 ? 0.5 : idx / (series.length - 1);
    const ratioY = (point.qps - minQps) / denom;
    const x = Math.round((padX + ratioX * innerW) * 100) / 100;
    const y = Math.round((padY + (1 - ratioY) * innerH) * 100) / 100;
    return { x, y, point };
  });

  // Build smooth cubic Bezier curve via midpoint / Catmull-Rom tangents
  let linePath = `M ${coords[0].x} ${coords[0].y}`;
  if (coords.length === 2) {
    linePath += ` L ${coords[1].x} ${coords[1].y}`;
  } else if (coords.length > 2) {
    const tension = 0.2;
    for (let i = 0; i < coords.length - 1; i += 1) {
      const p0 = coords[Math.max(0, i - 1)];
      const p1 = coords[i];
      const p2 = coords[i + 1];
      const p3 = coords[Math.min(coords.length - 1, i + 2)];

      const cp1x = Math.round((p1.x + (p2.x - p0.x) * tension) * 100) / 100;
      const cp1y = Math.round((p1.y + (p2.y - p0.y) * tension) * 100) / 100;
      const cp2x = Math.round((p2.x - (p3.x - p1.x) * tension) * 100) / 100;
      const cp2y = Math.round((p2.y - (p3.y - p1.y) * tension) * 100) / 100;

      linePath += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p2.x} ${p2.y}`;
    }
  }

  const baseLineY = Math.round((safeHeight - 4) * 100) / 100;
  const first = coords[0];
  const last = coords[coords.length - 1];
  const areaPath = `${linePath} L ${last.x} ${baseLineY} L ${first.x} ${baseLineY} Z`;

  const gridYs = [
    Math.round(padY * 100) / 100,
    Math.round((padY + innerH * 0.5) * 100) / 100,
    Math.round((padY + innerH) * 100) / 100,
  ];

  return {
    linePath,
    areaPath,
    coords,
    minQps,
    maxQps,
    gridYs,
  };
}

export function formatCompactCount(value: number): string {
  const n = Math.max(0, Number(value) || 0);
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString('en-US');
}
